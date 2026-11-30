from __future__ import annotations

import secrets
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import AuthContext, get_current_user
from app.core.errors import CosmivoError
from app.core.security import (
    create_access_token,
    hash_password,
    rate_limiter,
    sha256_hex,
    verify_password,
)
from app.db.models import Membership, Tenant, User
from app.db.session import get_db

router = APIRouter(prefix="/auth", tags=["Authentication"])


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


def _serialize_user_memberships(db: Session, user: User) -> list[dict]:
    rows = db.execute(
        select(Membership, Tenant)
        .join(Tenant, Tenant.id == Membership.tenant_id)
        .where(Membership.user_id == user.id, Membership.status == "active")
        .order_by(Membership.created_at.asc())
    ).all()
    return [
        {
            "id": tenant.id,
            "name": tenant.name,
            "status": tenant.status,
            "timezone": tenant.timezone,
            "role": membership.role,
            "settings": tenant.settings or {},
            "created_at": tenant.created_at.isoformat(),
        }
        for membership, tenant in rows
    ]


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

    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing:
        raise CosmivoError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists")

    raw_verify_token = secrets.token_urlsafe(24)
    is_admin = normalized_email in settings.platform_admin_email_set

    user = User(
        email=normalized_email,
        password_hash=hash_password(body.password),
        full_name=body.full_name.strip(),
        email_verified=False,
        email_verification_token_hash=sha256_hex(raw_verify_token),
        is_platform_admin=is_admin,
        mfa_enabled=is_admin and settings.cosmivo_env in {"development", "test"},
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(
        {"sub": user.id, "email": user.email},
        settings.cosmivo_jwt_secret,
        settings.cosmivo_access_token_ttl_minutes * 60,
    )
    response: dict = {
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "email_verified": user.email_verified,
            "is_platform_admin": user.is_platform_admin,
        },
        "access_token": token,
        "token_type": "bearer",
        "workspaces": [],
        "verification_required": True,
    }
    if settings.cosmivo_env in {"development", "test"}:
        response["dev_verification_token"] = raw_verify_token
    return response


@router.post("/verify-email")
def verify_email(
    body: VerifyEmailRequest,
    db: Session = Depends(get_db),
) -> dict:
    normalized_email = body.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if not user:
        raise CosmivoError(404, "USER_NOT_FOUND", "Account not found")
    if user.email_verified:
        return {"verified": True, "email": user.email}

    if not user.email_verification_token_hash or not secrets.compare_digest(
        user.email_verification_token_hash, sha256_hex(body.token.strip())
    ):
        raise CosmivoError(400, "INVALID_VERIFICATION_TOKEN", "Email verification token is invalid")

    user.email_verified = True
    user.email_verified_at = datetime.now(UTC)
    user.email_verification_token_hash = None
    db.commit()
    return {"verified": True, "email": user.email}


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
    user = db.scalar(select(User).where(User.email == normalized_email))
    if not user or not verify_password(body.password, user.password_hash):
        raise CosmivoError(401, "INVALID_CREDENTIALS", "Invalid email or password")

    token = create_access_token(
        {"sub": user.id, "email": user.email},
        settings.cosmivo_jwt_secret,
        settings.cosmivo_access_token_ttl_minutes * 60,
    )
    return {
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "email_verified": user.email_verified,
            "is_platform_admin": user.is_platform_admin,
        },
        "access_token": token,
        "token_type": "bearer",
        "workspaces": _serialize_user_memberships(db, user),
    }


@router.get("/me")
def me(
    current: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    user = db.get(User, current.user_id)
    if not user:
        raise CosmivoError(404, "USER_NOT_FOUND", "User not found")
    return {
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "email_verified": user.email_verified,
            "is_platform_admin": user.is_platform_admin,
            "mfa_enabled": user.mfa_enabled,
        },
        "workspaces": _serialize_user_memberships(db, user),
    }
