from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import WorkspaceContext, get_workspace_context, require_roles
from app.core.errors import CosmivoError
from app.db.models import AgentVersion, Campaign, CampaignContact, Contact
from app.db.session import get_db
from app.services.campaigns import (
    apply_campaign_action,
    attach_csv_to_campaign,
    compute_campaign_preview,
    create_campaign,
)

router = APIRouter(prefix="/campaigns", tags=["Campaigns"])


class CreateCampaignRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    agent_id: str
    schedule: dict[str, Any] = Field(default_factory=dict)
    retry_policy: dict[str, Any] | None = None


class AttachCampaignCsvRequest(BaseModel):
    csv_text: str = Field(min_length=5)
    column_mapping: dict[str, str] = Field(
        default_factory=lambda: {"phone": "phone", "name": "name", "consent_ref": "consent_ref"}
    )
    grant_consent_from_csv: bool = False
    default_consent_purpose: str = Field(default="campaign_outreach", max_length=128)


def _serialize_campaign(db: Session, settings: Settings, campaign: Campaign) -> dict[str, Any]:
    preview = compute_campaign_preview(
        db, settings=settings, workspace_id=campaign.workspace_id, campaign_id=campaign.id
    )
    version = db.get(AgentVersion, campaign.agent_version_id)
    return {
        "id": campaign.id,
        "workspace_id": campaign.workspace_id,
        "name": campaign.name,
        "agent_version_id": campaign.agent_version_id,
        "agent_id": version.agent_id if version else None,
        "agent_version_number": version.version if version else None,
        "status": campaign.status,
        "schedule": campaign.schedule or {},
        "retry_policy": campaign.retry_policy or {},
        "eligible_count": preview["eligible_count"],
        "estimated_max_cost_paise": preview["estimated_max_cost_paise"],
        "state_counts": preview["state_counts"],
        "created_at": campaign.created_at.isoformat(),
        "updated_at": campaign.updated_at.isoformat(),
    }


@router.get("")
def list_campaigns(
    status: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    stmt = select(Campaign).where(Campaign.workspace_id == ctx.workspace_id)
    if status:
        stmt = stmt.where(Campaign.status == status)
    rows = db.scalars(stmt.order_by(Campaign.created_at.desc()).limit(limit)).all()
    items = [_serialize_campaign(db, settings, c) for c in rows]
    return {"items": items, "total": len(items)}


@router.post("", status_code=201)
def create_draft_campaign(
    body: CreateCampaignRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    campaign = create_campaign(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        name=body.name,
        agent_id=body.agent_id,
        schedule=body.schedule,
        retry_policy=body.retry_policy,
    )
    return _serialize_campaign(db, settings, campaign)


@router.get("/{campaign_id}")
def get_campaign_detail(
    campaign_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    campaign = db.scalar(
        select(Campaign).where(Campaign.id == campaign_id, Campaign.workspace_id == ctx.workspace_id)
    )
    if not campaign:
        raise CosmivoError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found")

    rows = db.execute(
        select(CampaignContact, Contact)
        .join(Contact, Contact.id == CampaignContact.contact_id)
        .where(
            CampaignContact.campaign_id == campaign.id,
            CampaignContact.workspace_id == ctx.workspace_id,
        )
        .order_by(CampaignContact.created_at.desc())
        .limit(100)
    ).all()
    contacts = [
        {
            "id": cc.id,
            "contact_id": ct.id,
            "name": ct.name,
            "phone_e164": ct.phone_e164,
            "state": cc.state,
            "attempts": cc.attempts,
            "last_error": cc.last_error,
        }
        for cc, ct in rows
    ]
    return {
        **_serialize_campaign(db, settings, campaign),
        "contacts": contacts,
    }


@router.post("/{campaign_id}/contacts", status_code=201)
def import_campaign_contacts(
    campaign_id: str,
    body: AttachCampaignCsvRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    return attach_csv_to_campaign(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        campaign_id=campaign_id,
        csv_text=body.csv_text,
        column_mapping=body.column_mapping,
        default_consent_purpose=body.default_consent_purpose,
        grant_consent_from_csv=body.grant_consent_from_csv,
        settings=settings,
    )


@router.post("/{campaign_id}/preview")
def preview_campaign_cost(
    campaign_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    return compute_campaign_preview(
        db, settings=settings, workspace_id=ctx.workspace_id, campaign_id=campaign_id
    )


@router.post("/{campaign_id}/{action}")
def transition_campaign(
    campaign_id: str,
    action: str,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    campaign = apply_campaign_action(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        campaign_id=campaign_id,
        action=action,
    )
    return _serialize_campaign(db, settings, campaign)
