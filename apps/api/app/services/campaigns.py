from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import CosmivoError
from app.db.models import (
    Agent,
    AgentVersion,
    Call,
    Campaign,
    CampaignContact,
    Consent,
    Job,
    Tenant,
)
from app.services.audit import record_audit_log
from app.services.billing import calculate_max_reservation_paise, settle_call_funds
from app.services.contacts import (
    has_valid_consent,
    is_phone_suppressed,
    parse_csv_contacts,
    upsert_contact,
)

ALLOWED_CAMPAIGN_TRANSITIONS: dict[str, set[str]] = {
    "draft": {"scheduled", "running", "canceled"},
    "scheduled": {"running", "paused", "canceled"},
    "running": {"paused", "completed", "canceled", "failed"},
    "paused": {"running", "canceled"},
    "completed": set(),
    "canceled": set(),
    "failed": set(),
}


def create_campaign(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    name: str,
    agent_id: str,
    schedule: dict[str, Any] | None = None,
    retry_policy: dict[str, Any] | None = None,
) -> Campaign:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.tenant_id == tenant_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    if agent.status == "archived":
        raise CosmivoError(409, "AGENT_ARCHIVED", "Archived AI Employees cannot run campaigns")
    if not agent.published_version_id:
        raise CosmivoError(
            409,
            "AGENT_NOT_PUBLISHED",
            "Publish an immutable version of the AI Employee before creating a campaign",
        )

    version = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == agent.published_version_id,
            AgentVersion.tenant_id == tenant_id,
        )
    )
    if not version:
        raise CosmivoError(404, "AGENT_VERSION_NOT_FOUND", "Published version not found")

    policy = retry_policy or {"max_retries": 1, "retry_on": ["busy", "no_answer"], "backoff_minutes": 15}
    # FR-15: Retry policy restricted to busy/no_answer only
    allowed_retry_reasons = {"busy", "no_answer"}
    retry_on = [r for r in (policy.get("retry_on") or []) if r in allowed_retry_reasons]
    clean_policy = {
        "max_retries": max(0, min(3, int(policy.get("max_retries", 1)))),
        "retry_on": retry_on or ["busy", "no_answer"],
        "backoff_minutes": max(5, int(policy.get("backoff_minutes", 15))),
    }

    campaign = Campaign(
        tenant_id=tenant_id,
        name=name.strip(),
        agent_version_id=version.id,
        status="draft",
        schedule=schedule or {},
        retry_policy=clean_policy,
    )
    db.add(campaign)
    db.flush()
    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="campaign.create",
        resource_type="campaign",
        resource_id=campaign.id,
        metadata={"agent_version_id": version.id},
    )
    db.commit()
    db.refresh(campaign)
    return campaign


def attach_csv_to_campaign(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    campaign_id: str,
    csv_text: str,
    column_mapping: dict[str, str],
    default_consent_purpose: str = "campaign_outreach",
    grant_consent_from_csv: bool = False,
) -> dict[str, Any]:
    campaign = db.scalar(
        select(Campaign).where(Campaign.id == campaign_id, Campaign.tenant_id == tenant_id)
    )
    if not campaign:
        raise CosmivoError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found")
    if campaign.status not in {"draft", "paused"}:
        raise CosmivoError(409, "CAMPAIGN_LOCKED", "Contacts can only be imported into draft or paused campaigns")

    parsed = parse_csv_contacts(csv_text=csv_text, column_mapping=column_mapping)
    added_eligible = 0
    excluded_suppressed = 0
    excluded_no_consent = 0
    already_in_campaign = 0

    for row in parsed["valid_rows"]:
        contact = upsert_contact(
            db,
            tenant_id=tenant_id,
            phone=row["phone_e164"],
            name=row["name"],
            source="csv_campaign",
            fields=row["fields"],
        )
        if grant_consent_from_csv and row.get("consent_ref"):
            if not has_valid_consent(db, tenant_id=tenant_id, contact_id=contact.id):
                db.add(
                    Consent(
                        tenant_id=tenant_id,
                        contact_id=contact.id,
                        purpose=default_consent_purpose,
                        status="granted",
                        evidence_ref=row["consent_ref"],
                    )
                )
                db.flush()

        existing_cc = db.scalar(
            select(CampaignContact).where(
                CampaignContact.campaign_id == campaign.id,
                CampaignContact.contact_id == contact.id,
            )
        )
        if existing_cc:
            already_in_campaign += 1
            continue

        suppressed = is_phone_suppressed(db, tenant_id=tenant_id, phone_e164=contact.phone_e164)
        consented = has_valid_consent(db, tenant_id=tenant_id, contact_id=contact.id)

        if suppressed:
            state = "suppressed"
            err = "Excluded: phone number is suppressed"
            excluded_suppressed += 1
        elif not consented:
            state = "blocked"
            err = "Excluded: missing consent evidence"
            excluded_no_consent += 1
        else:
            state = "pending"
            err = None
            added_eligible += 1

        db.add(
            CampaignContact(
                tenant_id=tenant_id,
                campaign_id=campaign.id,
                contact_id=contact.id,
                state=state,
                attempts=0,
                last_error=err,
            )
        )

    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="campaign.import_contacts",
        resource_type="campaign",
        resource_id=campaign.id,
        metadata={
            "added_eligible": added_eligible,
            "excluded_suppressed": excluded_suppressed,
            "excluded_no_consent": excluded_no_consent,
            "invalid_rows": len(parsed["invalid_rows"]),
            "duplicate_rows": parsed["duplicate_rows"],
        },
    )
    db.commit()
    return {
        "campaign_id": campaign.id,
        "added_eligible": added_eligible,
        "excluded_suppressed": excluded_suppressed,
        "excluded_no_consent": excluded_no_consent,
        "already_in_campaign": already_in_campaign,
        "duplicate_rows": parsed["duplicate_rows"],
        "invalid_rows": parsed["invalid_rows"],
    }


def compute_campaign_preview(
    db: Session,
    *,
    settings: Settings,
    tenant_id: str,
    campaign_id: str,
) -> dict[str, Any]:
    campaign = db.scalar(
        select(Campaign).where(Campaign.id == campaign_id, Campaign.tenant_id == tenant_id)
    )
    if not campaign:
        raise CosmivoError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found")

    tenant = db.get(Tenant, tenant_id)
    version = db.get(AgentVersion, campaign.agent_version_id)
    t_settings = (tenant.settings or {}) if tenant else {}
    rate_per_min = int(t_settings.get("rate_paise_per_minute", settings.cosmivo_default_rate_paise_per_min))
    max_duration = int(((version.config if version else None) or {}).get("max_duration_seconds", 300))
    per_call_max = calculate_max_reservation_paise(max_duration, rate_per_min)

    counts_raw = dict(
        db.execute(
            select(CampaignContact.state, func.count(CampaignContact.id))
            .where(
                CampaignContact.campaign_id == campaign.id,
                CampaignContact.tenant_id == tenant_id,
            )
            .group_by(CampaignContact.state)
        ).all()
    )
    eligible = int(counts_raw.get("pending", 0) + counts_raw.get("queued", 0))
    return {
        "campaign_id": campaign.id,
        "eligible_count": eligible,
        "per_call_max_paise": per_call_max,
        "estimated_max_cost_paise": eligible * per_call_max,
        "state_counts": {k: int(v) for k, v in counts_raw.items()},
    }


def apply_campaign_action(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    campaign_id: str,
    action: str,
) -> Campaign:
    campaign = db.scalar(
        select(Campaign).where(Campaign.id == campaign_id, Campaign.tenant_id == tenant_id)
    )
    if not campaign:
        raise CosmivoError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found")

    action_to_status = {
        "start": "running",
        "schedule": "scheduled",
        "pause": "paused",
        "resume": "running",
        "cancel": "canceled",
    }
    target = action_to_status.get(action)
    if not target:
        raise CosmivoError(422, "INVALID_CAMPAIGN_ACTION", f"Unsupported action '{action}'")
    if target not in ALLOWED_CAMPAIGN_TRANSITIONS.get(campaign.status, set()):
        raise CosmivoError(
            409,
            "INVALID_STATE_TRANSITION",
            f"Cannot perform '{action}' when campaign status is '{campaign.status}'",
        )

    campaign.status = target

    if target == "running":
        # Enqueue eligible contacts into durable jobs table
        pending_contacts = db.scalars(
            select(CampaignContact).where(
                CampaignContact.campaign_id == campaign.id,
                CampaignContact.tenant_id == tenant_id,
                CampaignContact.state == "pending",
            )
        ).all()
        for cc in pending_contacts:
            cc.state = "queued"
            dedupe = f"campaign:{campaign.id}:contact:{cc.contact_id}:attempt:{cc.attempts + 1}"
            if not db.scalar(select(Job).where(Job.tenant_id == tenant_id, Job.dedupe_key == dedupe)):
                db.add(
                    Job(
                        tenant_id=tenant_id,
                        kind="dispatch_campaign_call",
                        payload={
                            "campaign_id": campaign.id,
                            "campaign_contact_id": cc.id,
                            "contact_id": cc.contact_id,
                            "agent_version_id": campaign.agent_version_id,
                        },
                        status="queued",
                        dedupe_key=dedupe,
                    )
                )

    elif target == "canceled":
        # FR-14: Cancel stops dispatch and releases queued reservations
        queued_cc = db.scalars(
            select(CampaignContact).where(
                CampaignContact.campaign_id == campaign.id,
                CampaignContact.tenant_id == tenant_id,
                CampaignContact.state.in_(["pending", "queued", "retry_scheduled"]),
            )
        ).all()
        for cc in queued_cc:
            cc.state = "canceled"

        queued_jobs = db.scalars(
            select(Job).where(
                Job.tenant_id == tenant_id,
                Job.status == "queued",
                Job.kind == "dispatch_campaign_call",
            )
        ).all()
        for job in queued_jobs:
            if (job.payload or {}).get("campaign_id") == campaign.id:
                job.status = "canceled"

        reserved_calls = db.scalars(
            select(Call).where(
                Call.tenant_id == tenant_id,
                Call.campaign_id == campaign.id,
                Call.status.in_(["queued", "reserved"]),
            )
        ).all()
        for call in reserved_calls:
            call.status = "canceled"
            reserved_amt = int((call.rate_snapshot or {}).get("reserved_paise", 0))
            if reserved_amt > 0:
                settle_call_funds(
                    db,
                    tenant_id=tenant_id,
                    call_id=call.id,
                    reserved_paise=reserved_amt,
                    actual_charge_paise=0,
                    idempotency_key=f"settle:{call.id}",
                )

    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action=f"campaign.{action}",
        resource_type="campaign",
        resource_id=campaign.id,
        metadata={"new_status": target},
    )
    db.commit()
    db.refresh(campaign)
    return campaign
