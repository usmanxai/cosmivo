from __future__ import annotations

import hashlib
import json
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.db.models import Agent, AgentKnowledgeSource, AgentVersion, KnowledgeSource, Voice
from app.services.audit import record_audit_log

ALLOWED_LOCALES = {"en-IN", "hi-IN", "te-IN"}
ALLOWED_ACTIONS = {"record_opt_out", "request_callback"}


class ExtractionFieldSchema(BaseModel):
    name: str = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9_]*$")
    type: Literal["string", "number", "boolean", "date", "enum"]
    required: bool = False
    description: str = Field(default="", max_length=240)
    enum_values: list[str] | None = None


class AgentConfigModel(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    purpose: str = Field(min_length=4, max_length=400)
    greeting: str = Field(min_length=4, max_length=600)
    disclosure: str = Field(
        default="Hello, this is an automated AI assistant calling on behalf of our business.",
        min_length=4,
        max_length=600,
    )
    objective: str = Field(min_length=4, max_length=500)
    system_prompt: str = Field(min_length=10, max_length=6000)
    allowed_topics: list[str] = Field(default_factory=list)
    forbidden_claims: list[str] = Field(default_factory=list)
    locale: Literal["en-IN", "hi-IN", "te-IN"] = "en-IN"
    voice_id: str = Field(default="sarvam-meera-en", min_length=2, max_length=128)
    knowledge_source_ids: list[str] = Field(default_factory=list)
    extraction_schema: list[ExtractionFieldSchema] = Field(default_factory=list)
    max_duration_seconds: int = Field(default=300, ge=30, le=1800)
    silence_timeout_seconds: int = Field(default=8, ge=3, le=30)
    fallback_message: str = Field(
        default="I want to make sure I give you accurate details. Let me connect or schedule a callback with our team.",
        min_length=4,
        max_length=500,
    )
    action_permissions: list[str] = Field(default_factory=lambda: ["record_opt_out"])
    recording_enabled: bool = False

    @field_validator("action_permissions")
    @classmethod
    def validate_actions(cls, value: list[str]) -> list[str]:
        invalid = [item for item in value if item not in ALLOWED_ACTIONS]
        if invalid:
            raise ValueError(f"Unsupported P0 action permissions: {', '.join(invalid)}")
        return list(dict.fromkeys(value))

    @field_validator("extraction_schema")
    @classmethod
    def unique_field_names(cls, value: list[ExtractionFieldSchema]) -> list[ExtractionFieldSchema]:
        names = [f.name for f in value]
        if len(names) != len(set(names)):
            raise ValueError("Extraction schema field names must be unique")
        return value


def compute_config_hash(config: dict[str, Any]) -> str:
    canonical = json.dumps(config, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def validate_voice_locale_pair(db: Session, locale: str, voice_id: str) -> Voice:
    if locale not in ALLOWED_LOCALES:
        raise CosmivoError(
            422,
            "UNSUPPORTED_LANGUAGE",
            f"Language locale '{locale}' is not in P0 pilot validation set (en-IN, hi-IN, te-IN)",
            [{"field": "locale", "message": "Choose en-IN, hi-IN, or te-IN"}],
        )
    voice = db.scalar(
        select(Voice).where(
            Voice.provider_voice_id == voice_id,
            Voice.locale == locale,
            Voice.enabled.is_(True),
        )
    )
    if not voice:
        raise CosmivoError(
            422,
            "UNSUPPORTED_VOICE_LANGUAGE_PAIR",
            f"Voice '{voice_id}' is not supported for locale '{locale}'",
            [{"field": "voice_id", "message": "Select an enabled voice matching the chosen language"}],
        )
    return voice


def validate_workspace_knowledge_refs(
    db: Session, workspace_id: str, source_ids: list[str]
) -> list[str]:
    if not source_ids:
        return []
    deduped = list(dict.fromkeys(source_ids))
    found_ids = set(
        db.scalars(
            select(KnowledgeSource.id).where(
                KnowledgeSource.workspace_id == workspace_id,
                KnowledgeSource.id.in_(deduped),
            )
        ).all()
    )
    missing = [sid for sid in deduped if sid not in found_ids]
    if missing:
        raise CosmivoError(
            404,
            "KNOWLEDGE_SOURCE_NOT_FOUND",
            "One or more knowledge sources do not belong to this workspace",
        )
    return deduped


def _sync_agent_knowledge_links(
    db: Session,
    *,
    workspace_id: str,
    agent_id: str,
    source_ids: list[str],
) -> None:
    existing = db.scalars(
        select(AgentKnowledgeSource).where(
            AgentKnowledgeSource.workspace_id == workspace_id,
            AgentKnowledgeSource.agent_id == agent_id,
        )
    ).all()
    desired = set(source_ids)
    kept: set[str] = set()
    for link in existing:
        if link.source_id not in desired:
            db.delete(link)
        else:
            kept.add(link.source_id)
    for sid in source_ids:
        if sid not in kept:
            db.add(
                AgentKnowledgeSource(
                    workspace_id=workspace_id,
                    agent_id=agent_id,
                    source_id=sid,
                )
            )


def serialize_version(v: AgentVersion) -> dict[str, Any]:
    return {
        "id": v.id,
        "workspace_id": v.workspace_id,
        "agent_id": v.agent_id,
        "version": v.version,
        "config": v.config,
        "hash": v.hash,
        "created_at": v.created_at.isoformat(),
    }


def serialize_agent(db: Session, agent: Agent) -> dict[str, Any]:
    published: AgentVersion | None = None
    if agent.published_version_id:
        published = db.scalar(
            select(AgentVersion).where(
                AgentVersion.id == agent.published_version_id,
                AgentVersion.workspace_id == agent.workspace_id,
            )
        )
    return {
        "id": agent.id,
        "workspace_id": agent.workspace_id,
        "name": agent.name,
        "status": agent.status,
        "published_version_id": agent.published_version_id,
        "draft_config": agent.draft_config,
        "published_version": serialize_version(published) if published else None,
        "created_at": agent.created_at.isoformat(),
        "updated_at": agent.updated_at.isoformat(),
    }


def create_agent(db: Session, workspace_id: str, actor_id: str, config: AgentConfigModel) -> Agent:
    validate_voice_locale_pair(db, config.locale, config.voice_id)
    config.knowledge_source_ids = validate_workspace_knowledge_refs(
        db, workspace_id, config.knowledge_source_ids
    )
    agent = Agent(
        workspace_id=workspace_id,
        name=config.name.strip(),
        status="draft",
        published_version_id=None,
        draft_config=config.model_dump(),
    )
    db.add(agent)
    db.flush()
    _sync_agent_knowledge_links(
        db,
        workspace_id=workspace_id,
        agent_id=agent.id,
        source_ids=config.knowledge_source_ids,
    )
    record_audit_log(
        db,
        workspace_id=workspace_id,
        actor_id=actor_id,
        action="agent.create",
        resource_type="agent",
        resource_id=agent.id,
        metadata={"name": agent.name, "locale": config.locale, "voice_id": config.voice_id},
    )
    db.commit()
    db.refresh(agent)
    return agent


def update_agent_draft(
    db: Session,
    workspace_id: str,
    actor_id: str,
    agent_id: str,
    patch: dict[str, Any],
) -> Agent:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    if agent.status == "archived":
        raise CosmivoError(409, "AGENT_ARCHIVED", "Archived AI Employees cannot be edited")

    merged = {**(agent.draft_config or {}), **patch}
    validated = AgentConfigModel.model_validate(merged)
    validate_voice_locale_pair(db, validated.locale, validated.voice_id)
    validated.knowledge_source_ids = validate_workspace_knowledge_refs(
        db, workspace_id, validated.knowledge_source_ids
    )

    agent.name = validated.name.strip()
    agent.draft_config = validated.model_dump()
    _sync_agent_knowledge_links(
        db,
        workspace_id=workspace_id,
        agent_id=agent.id,
        source_ids=validated.knowledge_source_ids,
    )
    record_audit_log(
        db,
        workspace_id=workspace_id,
        actor_id=actor_id,
        action="agent.draft_update",
        resource_type="agent",
        resource_id=agent.id,
        metadata={"updated_keys": list(patch.keys())},
    )
    db.commit()
    db.refresh(agent)
    return agent


def publish_agent(db: Session, workspace_id: str, actor_id: str, agent_id: str) -> AgentVersion:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    if agent.status == "archived":
        raise CosmivoError(409, "AGENT_ARCHIVED", "Cannot publish an archived AI Employee")

    validated = AgentConfigModel.model_validate(agent.draft_config)
    validate_voice_locale_pair(db, validated.locale, validated.voice_id)
    validated.knowledge_source_ids = validate_workspace_knowledge_refs(
        db, workspace_id, validated.knowledge_source_ids
    )

    config_dict = validated.model_dump()
    max_ver = db.scalar(
        select(func.max(AgentVersion.version)).where(
            AgentVersion.agent_id == agent.id,
            AgentVersion.workspace_id == workspace_id,
        )
    )
    next_version = (max_ver or 0) + 1
    version_row = AgentVersion(
        workspace_id=workspace_id,
        agent_id=agent.id,
        version=next_version,
        config=config_dict,
        hash=compute_config_hash(config_dict),
    )
    db.add(version_row)
    db.flush()

    agent.published_version_id = version_row.id
    agent.status = "published"
    record_audit_log(
        db,
        workspace_id=workspace_id,
        actor_id=actor_id,
        action="agent.publish",
        resource_type="agent_version",
        resource_id=version_row.id,
        metadata={"agent_id": agent.id, "version": next_version, "hash": version_row.hash},
    )
    db.commit()
    db.refresh(version_row)
    return version_row


def rollback_agent(
    db: Session, workspace_id: str, actor_id: str, agent_id: str, target_version_id: str
) -> AgentVersion:
    """FR-03: Rollback creates a NEW immutable publication rather than mutating history."""
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    target = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == target_version_id,
            AgentVersion.agent_id == agent_id,
            AgentVersion.workspace_id == workspace_id,
        )
    )
    if not target:
        raise CosmivoError(404, "AGENT_VERSION_NOT_FOUND", "Target historical version not found")

    agent.draft_config = dict(target.config)
    agent.name = str(target.config.get("name", agent.name))
    agent.status = "published"
    db.flush()
    return publish_agent(db, workspace_id, actor_id, agent_id)


def archive_agent(db: Session, workspace_id: str, actor_id: str, agent_id: str) -> Agent:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.workspace_id == workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    agent.status = "archived"
    record_audit_log(
        db,
        workspace_id=workspace_id,
        actor_id=actor_id,
        action="agent.archive",
        resource_type="agent",
        resource_id=agent.id,
        metadata={},
    )
    db.commit()
    db.refresh(agent)
    return agent
