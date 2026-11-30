from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from fastapi import Depends, Header, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import CosmivoError
from app.core.logging import tenant_id_ctx
from app.core.security import decode_access_token, rate_limiter, sha256_hex
from app.db.models import ApiKey, Membership, Tenant, User
from app.db.session import get_db


@dataclass(slots=True)
class AuthContext:
    user_id: str
    email: str
    full_name: str
    email_verified: bool
    is_platform_admin: bool
    mfa_enabled: bool


@dataclass(slots=True)
class TenantContext:
    tenant_id: str
    tenant_name: str
    tenant_status: str
    tenant_timezone: str
    tenant_settings: dict
    role: str
    actor_id: str
    auth_type: str
    scopes: list[str] = field(default_factory=list)
    user: AuthContext | None = None


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise CosmivoError(401, "UNAUTHENTICATED", "Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise CosmivoError(401, "UNAUTHENTICATED", "Empty bearer token")
    return token


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    token = _extract_bearer_token(authorization)
    secret = (
        settings.supabase_jwt_secret
        if settings.cosmivo_auth_mode == "supabase" and settings.supabase_jwt_secret
        else settings.cosmivo_jwt_secret
    )
    payload = decode_access_token(token, secret)
    user_id = str(payload.get("sub") or "")
    if not user_id:
        raise CosmivoError(401, "INVALID_TOKEN", "Token subject is missing")

    user = db.get(User, user_id)
    if not user:
        raise CosmivoError(401, "UNAUTHENTICATED", "User account no longer exists")

    return AuthContext(
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        email_verified=user.email_verified,
        is_platform_admin=user.is_platform_admin,
        mfa_enabled=user.mfa_enabled,
    )


def get_tenant_context(
    request: Request,
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-Id"),
    x_api_key: str | None = Header(default=None, alias="X-Api-Key"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TenantContext:
    """Resolve tenant exclusively from verified membership or scoped API key."""
    if x_api_key:
        key_hash = sha256_hex(x_api_key.strip())
        api_key = db.scalar(select(ApiKey).where(ApiKey.key_hash == key_hash))
        if not api_key or api_key.revoked_at is not None:
            raise CosmivoError(401, "INVALID_API_KEY", "API key is invalid or revoked")
        if api_key.expires_at is not None:
            exp = api_key.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=UTC)
            if datetime.now(UTC) >= exp:
                raise CosmivoError(401, "API_KEY_EXPIRED", "API key has expired")
        tenant = db.get(Tenant, api_key.tenant_id)
        if not tenant:
            raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")
        rate_limiter.check(f"key:{api_key.id}", limit=120, window_seconds=60)
        tenant_id_ctx.set(tenant.id)
        return TenantContext(
            tenant_id=tenant.id,
            tenant_name=tenant.name,
            tenant_status=tenant.status,
            tenant_timezone=tenant.timezone,
            tenant_settings=tenant.settings or {},
            role="admin",
            actor_id=api_key.id,
            auth_type="api_key",
            scopes=list(api_key.scopes or []),
            user=None,
        )

    user = get_current_user(authorization=authorization, db=db, settings=settings)

    query = select(Membership).where(
        Membership.user_id == user.user_id,
        Membership.status == "active",
    )
    if x_workspace_id:
        query = query.where(Membership.tenant_id == x_workspace_id.strip())
    membership = db.scalar(query.order_by(Membership.created_at.asc()))
    if not membership:
        if x_workspace_id:
            # Never leak whether another tenant exists
            raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found or inaccessible")
        raise CosmivoError(403, "NO_ACTIVE_WORKSPACE", "Create or join a workspace first")

    tenant = db.get(Tenant, membership.tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"tenant:{tenant.id}:{client_host}", limit=240, window_seconds=60)
    tenant_id_ctx.set(tenant.id)
    return TenantContext(
        tenant_id=tenant.id,
        tenant_name=tenant.name,
        tenant_status=tenant.status,
        tenant_timezone=tenant.timezone,
        tenant_settings=tenant.settings or {},
        role=membership.role,
        actor_id=user.user_id,
        auth_type="jwt",
        scopes=["*"],
        user=user,
    )


def require_roles(*allowed_roles: str) -> Callable[[TenantContext], TenantContext]:
    allowed = set(allowed_roles)

    def _dependency(ctx: TenantContext = Depends(get_tenant_context)) -> TenantContext:
        if ctx.auth_type == "api_key":
            return ctx
        if ctx.role not in allowed:
            raise CosmivoError(
                403,
                "FORBIDDEN_ROLE",
                f"Role '{ctx.role}' is not permitted to perform this operation",
            )
        return ctx

    return _dependency


def require_api_scope(scope: str) -> Callable[[TenantContext], TenantContext]:
    def _dependency(ctx: TenantContext = Depends(get_tenant_context)) -> TenantContext:
        if ctx.auth_type == "api_key" and scope not in ctx.scopes and "*" not in ctx.scopes:
            raise CosmivoError(403, "INSUFFICIENT_SCOPE", f"API key lacks required scope '{scope}'")
        return ctx

    return _dependency


def require_platform_admin(
    user: AuthContext = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    if not user.is_platform_admin:
        raise CosmivoError(403, "PLATFORM_ADMIN_REQUIRED", "Restricted to Cosmivo platform administrators")
    if settings.cosmivo_env in {"staging", "production"} and not user.mfa_enabled:
        raise CosmivoError(403, "MFA_REQUIRED", "Platform admin operations require MFA")
    return user
