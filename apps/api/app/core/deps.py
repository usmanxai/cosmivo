from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from fastapi import Depends, Header, Request
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import CosmivoError
from app.core.logging import tenant_id_ctx
from app.core.security import decode_access_token, rate_limiter, sha256_hex
from app.core.supabase import verify_supabase_access_token
from app.db.models import ApiKey, ImportBatch, Profile, RateSnapshot, Workspace, WorkspaceMember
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
class WorkspaceContext:
    workspace_id: str
    workspace_name: str
    workspace_status: str
    workspace_timezone: str
    workspace_settings: dict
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


def _ensure_postgres_auth_user_shim(
    db: Session,
    *,
    user_id: str,
    email: str,
    full_name: str,
    email_verified: bool,
    settings: Settings,
) -> None:
    """Create auth.users shim row only in local/test standalone Postgres when absent."""
    if not db.bind or db.bind.dialect.name != "postgresql":
        return
    try:
        exists = db.execute(text("SELECT 1 FROM auth.users WHERE id = :id"), {"id": user_id}).first()
        if exists is not None:
            return
    except SQLAlchemyError:
        db.rollback()
        return

    if settings.cosmivo_env not in {"development", "test"}:
        return
    try:
        with db.begin_nested():
            db.execute(
                text(
                    """
                    INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
                    VALUES (:id, :email, CAST(:meta AS jsonb), :confirmed_at)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": user_id,
                    "email": email,
                    "meta": json.dumps({"full_name": full_name}),
                    "confirmed_at": datetime.now(UTC) if email_verified else None,
                },
            )
    except SQLAlchemyError:
        pass


def sync_profile(
    db: Session,
    *,
    user_id: str,
    email: str,
    full_name: str,
    email_verified: bool,
    mfa_enabled: bool,
    settings: Settings,
) -> Profile:
    """Ensure authenticated Supabase Auth user has a corresponding profile row (no password stored)."""
    normalized_email = email.strip().lower()
    is_admin = normalized_email in settings.platform_admin_email_set
    profile = db.get(Profile, user_id)

    if profile is None:
        _ensure_postgres_auth_user_shim(
            db,
            user_id=user_id,
            email=normalized_email,
            full_name=full_name,
            email_verified=email_verified,
            settings=settings,
        )
        profile = db.get(Profile, user_id)

    if profile is None:
        existing_by_email = (
            db.scalar(select(Profile).where(Profile.email == normalized_email)) if normalized_email else None
        )
        if existing_by_email is not None and existing_by_email.id != user_id:
            if not email_verified:
                raise CosmivoError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists")
            stale_id = existing_by_email.id
            preserved_name = full_name or existing_by_email.full_name
            preserved_admin = is_admin or existing_by_email.is_platform_admin
            preserved_mfa = mfa_enabled or existing_by_email.mfa_enabled
            existing_by_email.email = f"migrated+{stale_id}@cosmivo.invalid"
            db.flush()

            profile = Profile(
                id=user_id,
                email=normalized_email,
                full_name=preserved_name,
                email_verified=True,
                email_verified_at=existing_by_email.email_verified_at or datetime.now(UTC),
                is_platform_admin=preserved_admin,
                mfa_enabled=preserved_mfa or (preserved_admin and settings.cosmivo_env in {"development", "test"}),
            )
            db.add(profile)
            db.flush()

            existing_ws_ids = {
                m.workspace_id
                for m in db.scalars(select(WorkspaceMember).where(WorkspaceMember.user_id == user_id)).all()
            }
            for member in db.scalars(select(WorkspaceMember).where(WorkspaceMember.user_id == stale_id)).all():
                if member.workspace_id in existing_ws_ids:
                    db.delete(member)
                else:
                    member.user_id = user_id
            db.execute(update(Workspace).where(Workspace.created_by == stale_id).values(created_by=user_id))
            db.execute(update(RateSnapshot).where(RateSnapshot.created_by == stale_id).values(created_by=user_id))
            db.execute(update(ImportBatch).where(ImportBatch.created_by == stale_id).values(created_by=user_id))
            db.flush()
            db.delete(existing_by_email)
            db.commit()
            db.refresh(profile)
            return profile

        profile = Profile(
            id=user_id,
            email=normalized_email,
            full_name=full_name,
            email_verified=email_verified,
            email_verified_at=datetime.now(UTC) if email_verified else None,
            is_platform_admin=is_admin,
            mfa_enabled=mfa_enabled or (is_admin and settings.cosmivo_env in {"development", "test"}),
        )
        db.add(profile)
        try:
            db.commit()
            db.refresh(profile)
        except IntegrityError:
            db.rollback()
            concurrent = db.get(Profile, user_id)
            if concurrent is None:
                raise
            profile = concurrent
    else:
        changed = False
        if normalized_email and profile.email != normalized_email:
            profile.email = normalized_email
            changed = True
        if full_name and not profile.full_name:
            profile.full_name = full_name
            changed = True
        if email_verified and not profile.email_verified:
            profile.email_verified = True
            profile.email_verified_at = datetime.now(UTC)
            changed = True
        if is_admin and not profile.is_platform_admin:
            profile.is_platform_admin = True
            changed = True
        if mfa_enabled and not profile.mfa_enabled:
            profile.mfa_enabled = True
            changed = True
        if changed:
            db.commit()
            db.refresh(profile)

    return profile


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    token = _extract_bearer_token(authorization)

    if settings.cosmivo_auth_mode == "supabase":
        identity = verify_supabase_access_token(token, settings)
        profile = sync_profile(
            db,
            user_id=identity.user_id,
            email=identity.email,
            full_name=identity.full_name,
            email_verified=identity.email_verified,
            mfa_enabled=identity.mfa_enabled,
            settings=settings,
        )
    else:
        if settings.cosmivo_env not in {"development", "test"}:
            raise CosmivoError(500, "AUTH_MODE_INVALID", "dev_stub auth is forbidden outside development/test")
        payload = decode_access_token(token, settings.cosmivo_jwt_secret)
        user_id = str(payload.get("sub") or "").strip()
        email = str(payload.get("email") or "").strip().lower()
        if not user_id:
            raise CosmivoError(401, "INVALID_TOKEN", "Token subject is missing")
        existing_profile = db.get(Profile, user_id)
        if existing_profile is None:
            if not email:
                raise CosmivoError(401, "UNAUTHENTICATED", "User profile no longer exists")
            profile = sync_profile(
                db,
                user_id=user_id,
                email=email,
                full_name=str(payload.get("full_name") or ""),
                email_verified=bool(payload.get("email_verified", False)),
                mfa_enabled=bool(payload.get("mfa_enabled", False)),
                settings=settings,
            )
        else:
            profile = existing_profile

    return AuthContext(
        user_id=profile.id,
        email=profile.email,
        full_name=profile.full_name,
        email_verified=profile.email_verified,
        is_platform_admin=profile.is_platform_admin,
        mfa_enabled=profile.mfa_enabled,
    )


def get_workspace_context(
    request: Request,
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-Id"),
    x_api_key: str | None = Header(default=None, alias="X-Api-Key"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> WorkspaceContext:
    """Resolve workspace strictly from verified workspace_members or scoped API key."""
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
        workspace = db.get(Workspace, api_key.workspace_id)
        if not workspace:
            raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")
        rate_limiter.check(f"key:{api_key.id}", limit=120, window_seconds=60)
        tenant_id_ctx.set(workspace.id)
        return WorkspaceContext(
            workspace_id=workspace.id,
            workspace_name=workspace.name,
            workspace_status=workspace.status,
            workspace_timezone=workspace.timezone,
            workspace_settings=workspace.settings or {},
            role="admin",
            actor_id=api_key.id,
            auth_type="api_key",
            scopes=list(api_key.scopes or []),
            user=None,
        )

    user = get_current_user(authorization=authorization, db=db, settings=settings)

    query = select(WorkspaceMember).where(
        WorkspaceMember.user_id == user.user_id,
        WorkspaceMember.status == "active",
    )
    if x_workspace_id:
        query = query.where(WorkspaceMember.workspace_id == x_workspace_id.strip())
    membership = db.scalar(query.order_by(WorkspaceMember.created_at.asc()))
    if not membership:
        if x_workspace_id:
            # Never leak whether another workspace exists
            raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found or inaccessible")
        raise CosmivoError(403, "NO_ACTIVE_WORKSPACE", "Create or join a workspace first")

    workspace = db.get(Workspace, membership.workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT set_config('request.jwt.claim.sub', :sub, true)"), {"sub": user.user_id})

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"workspace:{workspace.id}:{client_host}", limit=240, window_seconds=60)
    tenant_id_ctx.set(workspace.id)
    return WorkspaceContext(
        workspace_id=workspace.id,
        workspace_name=workspace.name,
        workspace_status=workspace.status,
        workspace_timezone=workspace.timezone,
        workspace_settings=workspace.settings or {},
        role=membership.role,
        actor_id=user.user_id,
        auth_type="jwt",
        scopes=["*"],
        user=user,
    )


def require_roles(*allowed_roles: str) -> Callable[[WorkspaceContext], WorkspaceContext]:
    allowed = set(allowed_roles)

    def _dependency(ctx: WorkspaceContext = Depends(get_workspace_context)) -> WorkspaceContext:
        if ctx.auth_type == "api_key":
            return ctx
        if ctx.role not in allowed:
            raise CosmivoError(
                403,
                "INSUFFICIENT_ROLE",
                f"Role '{ctx.role}' cannot perform this action",
            )
        return ctx

    return _dependency


def require_api_scope(required_scope: str) -> Callable[[WorkspaceContext], WorkspaceContext]:
    def _dependency(ctx: WorkspaceContext = Depends(get_workspace_context)) -> WorkspaceContext:
        if ctx.auth_type == "api_key" and required_scope not in ctx.scopes and "*" not in ctx.scopes:
            raise CosmivoError(403, "INSUFFICIENT_API_SCOPE", f"API key lacks '{required_scope}' scope")
        return ctx

    return _dependency


def require_platform_admin(
    current: AuthContext = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    if not current.is_platform_admin:
        raise CosmivoError(403, "PLATFORM_ADMIN_REQUIRED", "Platform admin privileges required")
    if settings.cosmivo_env in {"staging", "production"} and not current.mfa_enabled:
        raise CosmivoError(403, "MFA_REQUIRED", "Platform admin operations require MFA")
    return current
