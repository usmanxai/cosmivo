from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import WorkspaceContext, get_workspace_context, require_roles
from app.core.errors import CosmivoError
from app.core.security import generate_media_token, rate_limiter
from app.db.models import Agent, AgentVersion, Call, VoiceSession
from app.db.session import get_db
from app.services.agents import (
    AgentConfigModel,
    archive_agent,
    create_agent,
    publish_agent,
    rollback_agent,
    serialize_agent,
    serialize_version,
    update_agent_draft,
)
from app.services.audit import record_audit_log

router = APIRouter(prefix="/agents", tags=["AI Employees"])


class PatchAgentRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    purpose: str | None = None
    greeting: str | None = None
    disclosure: str | None = None
    objective: str | None = None
    system_prompt: str | None = None
    allowed_topics: list[str] | None = None
    forbidden_claims: list[str] | None = None
    locale: str | None = None
    voice_id: str | None = None
    knowledge_source_ids: list[str] | None = None
    extraction_schema: list[dict[str, Any]] | None = None
    max_duration_seconds: int | None = None
    silence_timeout_seconds: int | None = None
    fallback_message: str | None = None
    action_permissions: list[str] | None = None
    recording_enabled: bool | None = None


class RollbackRequest(BaseModel):
    version_id: str


class CreateTestSessionRequest(BaseModel):
    version_id: str | None = None
    simulated_caller_name: str = Field(default="Browser Test Caller", max_length=120)


@router.get("")
def list_agents(
    status: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    stmt = select(Agent).where(Agent.workspace_id == ctx.workspace_id)
    if status:
        stmt = stmt.where(Agent.status == status)
    agents = db.scalars(stmt.order_by(Agent.created_at.desc()).limit(limit)).all()
    items = [serialize_agent(db, a) for a in agents]
    return {"items": items, "total": len(items)}


@router.post("", status_code=201)
def create_new_agent(
    body: AgentConfigModel,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    agent = create_agent(db, ctx.workspace_id, ctx.actor_id, body)
    return serialize_agent(db, agent)


@router.get("/{agent_id}")
def get_agent(
    agent_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == ctx.workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    return serialize_agent(db, agent)


@router.patch("/{agent_id}")
def patch_agent(
    agent_id: str,
    body: PatchAgentRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    patch = body.model_dump(exclude_none=True)
    agent = update_agent_draft(db, ctx.workspace_id, ctx.actor_id, agent_id, patch)
    return serialize_agent(db, agent)


@router.post("/{agent_id}/publish", status_code=201)
def publish_agent_version(
    agent_id: str,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    version = publish_agent(db, ctx.workspace_id, ctx.actor_id, agent_id)
    return serialize_version(version)


@router.post("/{agent_id}/rollback", status_code=201)
def rollback_agent_version(
    agent_id: str,
    body: RollbackRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    version = rollback_agent(db, ctx.workspace_id, ctx.actor_id, agent_id, body.version_id)
    return serialize_version(version)


@router.post("/{agent_id}/archive")
def archive_existing_agent(
    agent_id: str,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    agent = archive_agent(db, ctx.workspace_id, ctx.actor_id, agent_id)
    return serialize_agent(db, agent)


@router.get("/{agent_id}/versions")
def list_agent_versions(
    agent_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == ctx.workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    versions = db.scalars(
        select(AgentVersion)
        .where(AgentVersion.agent_id == agent_id, AgentVersion.workspace_id == ctx.workspace_id)
        .order_by(AgentVersion.version.desc())
    ).all()
    items = [serialize_version(v) for v in versions]
    return {"items": items, "total": len(items)}


@router.post("/{agent_id}/test-sessions", status_code=201)
def create_browser_test_session(
    agent_id: str,
    body: CreateTestSessionRequest | None = None,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Issue short-lived single-use browser voice session token (FR-04). Strictly isolated from PSTN."""
    rate_limiter.check(f"test_session:{ctx.workspace_id}", limit=30, window_seconds=60)
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == ctx.workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    if agent.status == "archived":
        raise CosmivoError(409, "AGENT_ARCHIVED", "Archived AI Employees cannot be tested")

    target_version_id = (body.version_id if body else None) or agent.published_version_id
    if not target_version_id:
        raise CosmivoError(
            409,
            "AGENT_NOT_PUBLISHED",
            "Publish an immutable version of this AI Employee before starting a browser voice test.",
        )

    version = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == target_version_id,
            AgentVersion.agent_id == agent.id,
            AgentVersion.workspace_id == ctx.workspace_id,
        )
    )
    if not version:
        raise CosmivoError(404, "AGENT_VERSION_NOT_FOUND", "Agent version not found")

    call = Call(
        workspace_id=ctx.workspace_id,
        contact_id=None,
        agent_version_id=version.id,
        campaign_id=None,
        provider_call_id=None,
        direction="browser_test",
        status="queued",
        rate_snapshot={"mode": "browser_test", "rate_paise_per_minute": 0},
        provider_metadata={
            "pstn_isolated": True,
            "caller_label": body.simulated_caller_name if body else "Browser Test Caller",
        },
    )
    db.add(call)
    db.flush()

    raw_token, token_hash = generate_media_token()
    expires_at = datetime.now(UTC) + timedelta(seconds=settings.cosmivo_media_token_ttl_seconds)
    session = VoiceSession(
        workspace_id=ctx.workspace_id,
        call_id=call.id,
        agent_version_id=version.id,
        session_type="browser_test",
        token_hash=token_hash,
        expires_at=expires_at,
    )
    db.add(session)
    db.flush()
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="agent.browser_test_session_created",
        resource_type="voice_session",
        resource_id=session.id,
        metadata={"agent_id": agent.id, "agent_version_id": version.id, "call_id": call.id},
    )
    db.commit()
    db.refresh(session)

    return {
        "session_id": session.id,
        "call_id": call.id,
        "agent_id": agent.id,
        "agent_version_id": version.id,
        "version": version.version,
        "session_type": "browser_test",
        "pstn_isolated": True,
        "media_token": raw_token,
        "expires_at": expires_at.isoformat(),
        "ws_path": f"/v1/media/{session.id}",
    }
