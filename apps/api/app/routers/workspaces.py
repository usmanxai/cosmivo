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
    WorkspaceContext,
    get_current_user,
    get_workspace_context,
    require_roles,
)
from app.core.errors import CosmivoError
from app.db.models import Profile, Wallet, Workspace, WorkspaceMember
from app.db.session import get_db
from app.services.audit import record_audit_log
from app.services.billing import ensure_rate_snapshot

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


def _serialize_workspace(workspace: Workspace, role: str) -> dict:
    return {
        "id": workspace.id,
        "name": workspace.name,
        "status": workspace.status,
        "timezone": workspace.timezone,
        "settings": workspace.settings or {},
        "role": role,
        "created_at": workspace.created_at.isoformat(),
    }


@router.get("")
def list_workspaces(
    current: AuthContext = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.execute(
        select(WorkspaceMember, Workspace)
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == current.user_id, WorkspaceMember.status == "active")
        .order_by(WorkspaceMember.created_at.asc())
    ).all()
    items = [_serialize_workspace(ws, member.role) for member, ws in rows]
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
    workspace = Workspace(
        name=body.name.strip(),
        status="active",
        timezone=tz,
        settings=default_settings,
        created_by=current.user_id,
    )
    db.add(workspace)
    db.flush()

    member = WorkspaceMember(
        workspace_id=workspace.id,
        user_id=current.user_id,
        role="owner",
        status="active",
    )
    wallet = Wallet(
        workspace_id=workspace.id,
        currency="INR",
        available_paise=0,
        reserved_paise=0,
    )
    db.add(member)
    db.add(wallet)
    ensure_rate_snapshot(
        db,
        workspace_id=workspace.id,
        rate_paise_per_minute=settings.cosmivo_default_rate_paise_per_min,
        created_by=current.user_id,
    )
    record_audit_log(
        db,
        workspace_id=workspace.id,
        actor_id=current.user_id,
        action="workspace.create",
        resource_type="workspace",
        resource_id=workspace.id,
        metadata={"name": workspace.name, "timezone": workspace.timezone},
    )
    db.commit()
    db.refresh(workspace)
    return _serialize_workspace(workspace, "owner")


@router.get("/current")
def get_current_workspace(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    workspace = db.get(Workspace, ctx.workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")
    return _serialize_workspace(workspace, ctx.role)


@router.patch("/current")
def update_current_workspace(
    body: UpdateWorkspaceRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    workspace = db.get(Workspace, ctx.workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    merged = dict(workspace.settings or {})
    if body.name is not None:
        workspace.name = body.name.strip()
    if body.timezone is not None:
        workspace.timezone = _validate_timezone(body.timezone)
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

    workspace.settings = merged
    record_audit_log(
        db,
        workspace_id=workspace.id,
        actor_id=ctx.actor_id,
        action="workspace.update",
        resource_type="workspace",
        resource_id=workspace.id,
        metadata={"updated_fields": body.model_dump(exclude_none=True)},
    )
    db.commit()
    db.refresh(workspace)
    return _serialize_workspace(workspace, ctx.role)


@router.get("/members")
def list_workspace_members(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.execute(
        select(WorkspaceMember, Profile)
        .join(Profile, Profile.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == ctx.workspace_id)
        .order_by(WorkspaceMember.created_at.asc())
    ).all()
    items = [
        {
            "id": m.id,
            "user_id": p.id,
            "email": p.email,
            "full_name": p.full_name,
            "role": m.role,
            "status": m.status,
            "created_at": m.created_at.isoformat(),
        }
        for m, p in rows
    ]
    return {"items": items, "total": len(items)}
