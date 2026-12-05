from __future__ import annotations

import secrets
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import AuthContext, get_current_user, sync_profile
from app.core.errors import CosmivoError
from app.core.security import create_access_token, hash_password, rate_limiter, sha256_hex, verify_password
from app.core.supabase import supabase_auth_login, supabase_auth_signup
from app.db.models import Profile, Workspace, WorkspaceMember
from app.db.session import get_db

router = APIRouter(prefix="/auth", tags=["Authentication"])

# Ephemeral RAM-only dev store for offline dev_stub mode (NO passwords persisted to Cosmivo DB tables).
_DEV_STUB_IDENTITIES: dict[str, dict] = {}


class SignupRequest(BaseModel):
    email: str = Field(min_length=5, max_length=320)
    password: str = Field(min_length=10, max_length=128)
    full_name: str = Field(default="", max_length=200)


class VerifyEmailRequest(BaseModel):
    email: str = Field(min_length=5, max_length=320)
    token: str = Field(min_length=8, max_length=200)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=320)
    password: str = Field(min_length=1, max_length=128)


def _serialize_user_workspaces(db: Session, user_id: str) -> list[dict]:
    rows = db.execute(
        select(WorkspaceMember, Workspace)
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == user_id, WorkspaceMember.status == "active")
        .order_by(WorkspaceMember.created_at.asc())
    ).all()
    return [
        {
            "id": ws.id,
            "name": ws.name,
            "status": ws.status,
            "timezone": ws.timezone,
            "role": member.role,
            "settings": ws.settings or {},
            "created_at": ws.created_at.isoformat(),
        }
        for member, ws in rows
    ]


def _serialize_profile(profile: Profile) -> dict:
    return {
        "id": profile.id,
        "email": profile.email,
        "full_name": profile.full_name,
        "email_verified": profile.email_verified,
        "is_platform_admin": profile.is_platform_admin,
        "mfa_enabled": profile.mfa_enabled,
    }


@router.get("/config")
def auth_client_config(settings: Settings = Depends(get_settings)) -> dict:
    """Expose public non-secret Supabase Auth config (never exposes service role key)."""
    url = settings.supabase_url.strip()
    anon_key = settings.supabase_anon_key.strip()
    supabase_configured = bool(url and anon_key and not anon_key.startswith("sb_secret_"))
    return {
        "auth_mode": settings.cosmivo_auth_mode,
        "supabase_configured": supabase_configured,
        "supabase_url": url if supabase_configured else "",
        "supabase_anon_key": anon_key if supabase_configured else "",
    }


@router.post("/signup", status_code=201)
def signup(
    body: SignupRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"auth:signup:{host}", limit=20, window_seconds=60)

    normalized_email = body.email.strip().lower()
    if "@" not in normalized_email or "." not in normalized_email.split("@", 1)[1]:
        raise CosmivoError(
            422,
            "VALIDATION_ERROR",
            "Invalid email address",
            [{"field": "email", "message": "Provide a valid email address"}],
        )

    if settings.cosmivo_auth_mode == "supabase":
        supa = supabase_auth_signup(
            settings=settings,
            email=normalized_email,
            password=body.password,
            full_name=body.full_name.strip(),
        )
        supa_user = supa.get("user") or supa
        user_id = str(supa_user.get("id") or "")
        session = supa.get("session") or {}
        access_token = session.get("access_token") or supa.get("access_token") or ""
        is_verified = bool(supa_user.get("email_confirmed_at") or supa_user.get("confirmed_at"))
        is_admin = normalized_email in settings.platform_admin_email_set

        profile = (
            sync_profile(
                db,
                user_id=user_id,
                email=normalized_email,
                full_name=body.full_name.strip(),
                email_verified=is_verified,
                mfa_enabled=False,
                settings=settings,
            )
            if user_id
            else None
        )

        return {
            "user": _serialize_profile(profile)
            if profile
            else {
                "id": user_id,
                "email": normalized_email,
                "full_name": body.full_name.strip(),
                "email_verified": is_verified,
                "is_platform_admin": is_admin,
                "mfa_enabled": False,
            },
            "access_token": access_token,
            "token_type": "bearer",
            "workspaces": _serialize_user_workspaces(db, user_id) if user_id else [],
            "verification_required": not is_verified,
        }

    # Explicit offline dev_stub mode (development/test only; no DB password column)
    if settings.cosmivo_env not in {"development", "test"}:
        raise CosmivoError(500, "AUTH_MODE_INVALID", "dev_stub auth is forbidden outside development/test")

    if normalized_email in _DEV_STUB_IDENTITIES or db.scalar(
        select(Profile).where(Profile.email == normalized_email)
    ):
        raise CosmivoError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists")

    user_id = str(uuid4())
    raw_verify_token = secrets.token_urlsafe(24)
    is_admin = normalized_email in settings.platform_admin_email_set
    _DEV_STUB_IDENTITIES[normalized_email] = {
        "id": user_id,
        "password_hash": hash_password(body.password),
        "verify_hash": sha256_hex(raw_verify_token),
        "email_verified": False,
    }

    profile = Profile(
        id=user_id,
        email=normalized_email,
        full_name=body.full_name.strip(),
        email_verified=False,
        is_platform_admin=is_admin,
        mfa_enabled=is_admin,
    )
    db.add(profile)
    db.commit()
    db.refresh(profile)

    token = create_access_token(
        {
            "sub": profile.id,
            "email": profile.email,
            "aud": "authenticated",
            "email_verified": profile.email_verified,
            "user_metadata": {"full_name": profile.full_name},
        },
        settings.cosmivo_jwt_secret,
        settings.cosmivo_access_token_ttl_minutes * 60,
    )
    return {
        "user": _serialize_profile(profile),
        "access_token": token,
        "token_type": "bearer",
        "workspaces": [],
        "verification_required": True,
        "dev_verification_token": raw_verify_token,
    }


@router.post("/verify-email")
def verify_email(
    body: VerifyEmailRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    if settings.cosmivo_auth_mode == "supabase":
        raise CosmivoError(
            400,
            "SUPABASE_MANAGED_VERIFICATION",
            "Email verification is completed via Supabase Auth confirmation link or OTP.",
        )

    normalized_email = body.email.strip().lower()
    profile = db.scalar(select(Profile).where(Profile.email == normalized_email))
    dev_rec = _DEV_STUB_IDENTITIES.get(normalized_email)
    if not profile or not dev_rec:
        raise CosmivoError(404, "USER_NOT_FOUND", "Account not found")
    if profile.email_verified:
        return {"verified": True, "email": profile.email}

    if not secrets.compare_digest(dev_rec["verify_hash"], sha256_hex(body.token.strip())):
        raise CosmivoError(400, "INVALID_VERIFICATION_TOKEN", "Email verification token is invalid")

    dev_rec["email_verified"] = True
    profile.email_verified = True
    profile.email_verified_at = datetime.now(UTC)
    db.commit()
    return {"verified": True, "email": profile.email}


@router.post("/login")
def login(
    body: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"auth:login:{host}", limit=30, window_seconds=60)
    normalized_email = body.email.strip().lower()

    if settings.cosmivo_auth_mode == "supabase":
        supa = supabase_auth_login(settings=settings, email=normalized_email, password=body.password)
        supa_user = supa.get("user") or {}
        user_id = str(supa_user.get("id") or "")
        access_token = str(supa.get("access_token") or "")
        is_verified = bool(supa_user.get("email_confirmed_at") or supa_user.get("confirmed_at"))
        full_name = str((supa_user.get("user_metadata") or {}).get("full_name") or "").strip()
        is_admin = normalized_email in settings.platform_admin_email_set

        profile = (
            sync_profile(
                db,
                user_id=user_id,
                email=normalized_email,
                full_name=full_name,
                email_verified=is_verified,
                mfa_enabled=False,
                settings=settings,
            )
            if user_id
            else None
        )

        return {
            "user": _serialize_profile(profile)
            if profile
            else {
                "id": user_id,
                "email": normalized_email,
                "full_name": full_name,
                "email_verified": is_verified,
                "is_platform_admin": is_admin,
                "mfa_enabled": False,
            },
            "access_token": access_token,
            "token_type": "bearer",
            "workspaces": _serialize_user_workspaces(db, user_id) if user_id else [],
        }

    if settings.cosmivo_env not in {"development", "test"}:
        raise CosmivoError(500, "AUTH_MODE_INVALID", "dev_stub auth is forbidden outside development/test")

    dev_rec = _DEV_STUB_IDENTITIES.get(normalized_email)
    profile = db.scalar(select(Profile).where(Profile.email == normalized_email))
    if not dev_rec or not profile or not verify_password(body.password, dev_rec["password_hash"]):
        raise CosmivoError(401, "INVALID_CREDENTIALS", "Invalid email or password")

    token = create_access_token(
        {
            "sub": profile.id,
            "email": profile.email,
            "aud": "authenticated",
            "email_verified": profile.email_verified,
            "user_metadata": {"full_name": profile.full_name},
        },
        settings.cosmivo_jwt_secret,
        settings.cosmivo_access_token_ttl_minutes * 60,
    )
    return {
        "user": _serialize_profile(profile),
        "access_token": token,
        "token_type": "bearer",
        "workspaces": _serialize_user_workspaces(db, profile.id),
    }


@router.get("/me")
def me(
    current: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    profile = db.get(Profile, current.user_id)
    if not profile:
        raise CosmivoError(404, "USER_NOT_FOUND", "Profile not found")
    return {
        "user": _serialize_profile(profile),
        "workspaces": _serialize_user_workspaces(db, profile.id),
    }
