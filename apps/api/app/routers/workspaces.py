from __future__ import annotations

import re
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import (
    AuthContext,
    TenantContext,
    get_current_user,
    get_tenant_context,
    require_roles,
)
from app.core.errors import CosmivoError
from app.db.models import Membership, Tenant, User, Wallet
from app.db.session import get_db
from app.services.audit import record_audit_log

router = APIRouter(prefix="/workspaces", tags=["Workspaces"])

_TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class CreateWorkspaceRequest(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    permitted_use_case: str = Field(default="consented_lead_followup", max_length=120)


class UpdateWorkspaceRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    timezone: str | None = Field(default=None, max_length=64)
    calling_window_start: str | None = None
    calling_window_end: str | None = None
    permitted_use_case: str | None = Field(default=None, max_length=120)
    business_verified: bool | None = None
    recording_enabled: bool | None = None
    retention_transcripts_days: int | None = Field(default=None, ge=7, le=365)
    retention_recordings_days: int | None = Field(default=None, ge=1, le=90)
    daily_spend_limit_paise: int | None = Field(default=None, ge=0)


def _validate_timezone(tz: str) -> str:
    try:
        ZoneInfo(tz)
        return tz
    except Exception as exc:
        raise CosmivoError(
            422,
            "INVALID_TIMEZONE",
            "Unknown IANA timezone",
            [{"field": "timezone", "message": f"Invalid timezone '{tz}'"}],
        ) from exc


def _serialize_workspace(tenant: Tenant, role: str) -> dict:
    return {
        "id": tenant.id,
        "name": tenant.name,
        "status": tenant.status,
        "timezone": tenant.timezone,
        "settings": tenant.settings or {},
        "role": role,
        "created_at": tenant.created_at.isoformat(),
    }


@router.get("")
def list_workspaces(
    current: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.execute(
        select(Membership, Tenant)
        .join(Tenant, Tenant.id == Membership.tenant_id)
        .where(Membership.user_id == current.user_id, Membership.status == "active")
        .order_by(Membership.created_at.asc())
    ).all()
    items = [_serialize_workspace(tenant, membership.role) for membership, tenant in rows]
    return {"items": items, "total": len(items)}


@router.post("", status_code=201)
def create_workspace(
    body: CreateWorkspaceRequest,
    current: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    if not current.email_verified:
        raise CosmivoError(
            403,
            "EMAIL_NOT_VERIFIED",
            "Verify your email address before creating a workspace",
        )

    tz = _validate_timezone(body.timezone)
    default_settings = {
        "business_verified": True if settings.cosmivo_env in {"development", "test"} else False,
        "permitted_use_case": body.permitted_use_case.strip(),
        "calling_window_start": settings.cosmivo_default_calling_window_start,
        "calling_window_end": settings.cosmivo_default_calling_window_end,
        "recording_enabled": settings.cosmivo_recording_enabled_default,
        "retention_transcripts_days": 90,
        "retention_recordings_days": 30,
        "daily_spend_limit_paise": None,
        "rate_paise_per_minute": settings.cosmivo_default_rate_paise_per_min,
    }
    tenant = Tenant(
        name=body.name.strip(),
        status="active",
        timezone=tz,
        settings=default_settings,
    )
    db.add(tenant)
    db.flush()

    membership = Membership(
        tenant_id=tenant.id,
        user_id=current.user_id,
        role="owner",
        status="active",
    )
    wallet = Wallet(
        tenant_id=tenant.id,
        currency="INR",
        available_paise=0,
        reserved_paise=0,
    )
    db.add(membership)
    db.add(wallet)
    record_audit_log(
        db,
        tenant_id=tenant.id,
        actor_id=current.user_id,
        action="workspace.create",
        resource_type="tenant",
        resource_id=tenant.id,
        metadata={"name": tenant.name, "timezone": tenant.timezone},
    )
    db.commit()
    db.refresh(tenant)
    return _serialize_workspace(tenant, "owner")


@router.get("/current")
def get_current_workspace(
    ctx: TenantContext = Depends(get_tenant_context),
    db: Session = Depends(get_db),
) -> dict:
    tenant = db.get(Tenant, ctx.tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")
    return _serialize_workspace(tenant, ctx.role)


@router.patch("/current")
def update_current_workspace(
    body: UpdateWorkspaceRequest,
    ctx: TenantContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    tenant = db.get(Tenant, ctx.tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    merged = dict(tenant.settings or {})
    if body.name is not None:
        tenant.name = body.name.strip()
    if body.timezone is not None:
        tenant.timezone = _validate_timezone(body.timezone)
    if body.calling_window_start is not None:
        if not _TIME_RE.match(body.calling_window_start):
            raise CosmivoError(422, "VALIDATION_ERROR", "calling_window_start must be HH:MM")
        merged["calling_window_start"] = body.calling_window_start
    if body.calling_window_end is not None:
        if not _TIME_RE.match(body.calling_window_end):
            raise CosmivoError(422, "VALIDATION_ERROR", "calling_window_end must be HH:MM")
        merged["calling_window_end"] = body.calling_window_end
    if body.permitted_use_case is not None:
        merged["permitted_use_case"] = body.permitted_use_case.strip()
    if body.business_verified is not None:
        merged["business_verified"] = body.business_verified
    if body.recording_enabled is not None:
        merged["recording_enabled"] = body.recording_enabled
    if body.retention_transcripts_days is not None:
        merged["retention_transcripts_days"] = body.retention_transcripts_days
    if body.retention_recordings_days is not None:
        merged["retention_recordings_days"] = body.retention_recordings_days
    if body.daily_spend_limit_paise is not None:
        merged["daily_spend_limit_paise"] = body.daily_spend_limit_paise

    tenant.settings = merged
    record_audit_log(
        db,
        tenant_id=tenant.id,
        actor_id=ctx.actor_id,
        action="workspace.update",
        resource_type="tenant",
        resource_id=tenant.id,
        metadata={"updated_fields": body.model_dump(exclude_none=True)},
    )
    db.commit()
    db.refresh(tenant)
    return _serialize_workspace(tenant, ctx.role)


@router.get("/members")
def list_workspace_members(
    ctx: TenantContext = Depends(get_tenant_context),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.tenant_id == ctx.tenant_id)
        .order_by(Membership.created_at.asc())
    ).all()
    items = [
        {
            "id": m.id,
            "user_id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "role": m.role,
            "status": m.status,
            "created_at": m.created_at.isoformat(),
        }
        for m, u in rows
    ]
    return {"items": items, "total": len(items)}
