from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import CosmivoError
from app.core.logging import call_id_ctx, campaign_id_ctx, get_logger, tenant_id_ctx
from app.db.models import (
    AgentVersion,
    Call,
    Campaign,
    CampaignContact,
    Contact,
    Job,
    LeadEvent,
    Workspace,
)
from app.services.billing import ensure_rate_snapshot, reserve_call_funds, settle_call_funds
from app.services.call_state import transition_call_status
from app.services.dispatch_gate import evaluate_dispatch_gate
from engine.providers.registry import build_provider_bundle

logger = get_logger("workers.dispatcher")


def claim_next_job(db: Session, *, kinds: list[str], lease_seconds: int = 60) -> Job | None:
    """Lease one queued job using SELECT FOR UPDATE SKIP LOCKED on PostgreSQL/Supabase."""
    now = datetime.now(UTC)
    stmt = (
        select(Job)
        .where(
            Job.kind.in_(kinds),
            Job.status == "queued",
            Job.run_at <= now,
        )
        .order_by(Job.run_at.asc(), Job.created_at.asc())
        .limit(1)
    )
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)

    job = db.scalar(stmt)
    if not job:
        return None
    job.status = "leased"
    job.lease_until = now + timedelta(seconds=lease_seconds)
    job.attempts += 1
    db.commit()
    db.refresh(job)
    return job


async def process_dispatch_job(
    db: Session,
    *,
    job: Job,
    settings: Settings,
    now_utc: datetime | None = None,
    bypass_window_check: bool = False,
) -> dict[str, Any]:
    payload = job.payload or {}
    workspace = db.get(Workspace, job.workspace_id)
    if not workspace:
        job.status = "failed"
        job.last_error = "WORKSPACE_NOT_FOUND"
        db.commit()
        return {"status": "failed", "reason": "WORKSPACE_NOT_FOUND"}

    tenant_id_ctx.set(workspace.id)
    campaign_id = payload.get("campaign_id")
    if campaign_id:
        campaign_id_ctx.set(str(campaign_id))
        campaign = db.scalar(
            select(Campaign).where(Campaign.id == campaign_id, Campaign.workspace_id == workspace.id)
        )
        if not campaign or campaign.status != "running":
            job.status = "canceled" if (campaign and campaign.status == "canceled") else "queued"
            job.lease_until = None
            job.run_at = datetime.now(UTC) + timedelta(seconds=30)
            db.commit()
            return {"status": job.status, "reason": "CAMPAIGN_NOT_RUNNING"}

    call_id = payload.get("call_id")
    call: Call | None = None
    if call_id:
        call = db.scalar(select(Call).where(Call.id == call_id, Call.workspace_id == workspace.id))

    agent_version_id = str(payload.get("agent_version_id") or (call.agent_version_id if call else ""))
    agent_version = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == agent_version_id,
            AgentVersion.workspace_id == workspace.id,
        )
    )
    contact_id = str(payload.get("contact_id") or (call.contact_id if call else ""))
    contact = db.scalar(
        select(Contact).where(Contact.id == contact_id, Contact.workspace_id == workspace.id)
    )
    if not agent_version or not contact:
        job.status = "failed"
        job.last_error = "MISSING_AGENT_VERSION_OR_CONTACT"
        db.commit()
        return {"status": "failed", "reason": "MISSING_AGENT_VERSION_OR_CONTACT"}

    if not call:
        call = Call(
            workspace_id=workspace.id,
            contact_id=contact.id,
            agent_version_id=agent_version.id,
            campaign_id=campaign_id,
            direction="outbound",
            status="queued",
            rate_snapshot={},
            provider_metadata={"job_id": job.id},
        )
        db.add(call)
        db.flush()

    call_id_ctx.set(call.id)
    lead_event_id = payload.get("lead_event_id")
    lead_event = db.get(LeadEvent, str(lead_event_id)) if lead_event_id else None

    gate = evaluate_dispatch_gate(
        db,
        settings=settings,
        workspace=workspace,
        agent_version=agent_version,
        contact=contact,
        now_utc=now_utc,
        bypass_window_check=bypass_window_check,
    )
    if not gate.allowed:
        transition_call_status(call, "blocked", failure_reason=gate.reason_code)
        if payload.get("campaign_contact_id"):
            cc = db.get(CampaignContact, str(payload["campaign_contact_id"]))
            if cc:
                cc.state = "blocked"
                cc.last_error = gate.reason_message
        if lead_event:
            lead_event.call_id = call.id
            lead_event.status = "blocked"
        job.status = "completed"
        job.last_error = gate.reason_code
        db.commit()
        return {"status": "blocked", "call_id": call.id, "reason": gate.reason_code}

    try:
        reserve_call_funds(
            db,
            workspace_id=workspace.id,
            call_id=call.id,
            amount_paise=gate.max_cost_paise,
            idempotency_key=f"reserve:{call.id}",
        )
    except CosmivoError as exc:
        transition_call_status(call, "blocked", failure_reason=exc.code)
        if lead_event:
            lead_event.call_id = call.id
            lead_event.status = "blocked"
        job.status = "completed"
        job.last_error = exc.code
        db.commit()
        return {"status": "blocked", "call_id": call.id, "reason": exc.code}

    rate_snap = ensure_rate_snapshot(
        db,
        workspace_id=workspace.id,
        rate_paise_per_minute=gate.rate_paise_per_minute,
    )
    call.rate_snapshot_id = rate_snap.id
    call.rate_snapshot = {
        "rate_paise_per_minute": gate.rate_paise_per_minute,
        "reserved_paise": gate.max_cost_paise,
        "mode": gate.provider_mode,
    }
    transition_call_status(call, "reserved")
    db.commit()

    bundle = build_provider_bundle(settings)
    try:
        dial_res = await bundle.telephony.dial(
            call_id=call.id,
            to_e164=contact.phone_e164,
            from_e164=gate.from_e164 or "+918000000000",
            callback_url=f"{settings.cosmivo_base_url}/v1/webhooks/telephony/{gate.provider_mode}",
            metadata={"workspace_id": workspace.id, "agent_version_id": agent_version.id},
        )
        call.provider_call_id = dial_res.provider_call_id
        call.provider_metadata = {**(call.provider_metadata or {}), **dial_res.metadata, "mode": dial_res.mode}
        transition_call_status(call, "dialing")
        if payload.get("campaign_contact_id"):
            cc = db.get(CampaignContact, str(payload["campaign_contact_id"]))
            if cc:
                cc.state = "dialing"
                cc.attempts += 1
        if lead_event:
            lead_event.call_id = call.id
            lead_event.status = "dispatched"
        job.status = "completed"
        db.commit()
        logger.info("Dispatched call", extra={"extra_data": {"mode": dial_res.mode}})
        return {
            "status": "dialing",
            "call_id": call.id,
            "provider_call_id": dial_res.provider_call_id,
            "mode": dial_res.mode,
        }
    except Exception as exc:
        transition_call_status(call, "failed", failure_reason="TELEPHONY_DIAL_ERROR")
        settle_call_funds(
            db,
            workspace_id=workspace.id,
            call_id=call.id,
            reserved_paise=gate.max_cost_paise,
            actual_charge_paise=0,
            idempotency_key=f"settle:{call.id}",
            billable_seconds=0,
            rate_paise_per_minute=gate.rate_paise_per_minute,
            rate_snapshot_id=rate_snap.id,
        )
        if lead_event:
            lead_event.call_id = call.id
            lead_event.status = "failed"
        job.status = "failed"
        job.last_error = type(exc).__name__
        db.commit()
        return {"status": "failed", "call_id": call.id, "reason": type(exc).__name__}


def schedule_campaign_retry_if_eligible(
    db: Session,
    *,
    call: Call,
) -> bool:
    """FR-15: Retry policy for busy/no_answer only, never after opt-out or completed."""
    if not call.campaign_id or not call.contact_id:
        return False
    if call.status not in {"busy", "no_answer"}:
        return False

    campaign = db.scalar(
        select(Campaign).where(Campaign.id == call.campaign_id, Campaign.workspace_id == call.workspace_id)
    )
    cc = db.scalar(
        select(CampaignContact).where(
            CampaignContact.campaign_id == call.campaign_id,
            CampaignContact.contact_id == call.contact_id,
            CampaignContact.workspace_id == call.workspace_id,
        )
    )
    if not campaign or not cc or campaign.status != "running" or cc.state in {"suppressed", "canceled"}:
        return False

    policy = campaign.retry_policy or {}
    retry_on = set(policy.get("retry_on") or ["busy", "no_answer"])
    max_retries = int(policy.get("max_retries", 1))
    backoff_minutes = int(policy.get("backoff_minutes", 15))

    if call.status not in retry_on or cc.attempts > max_retries:
        return False

    cc.state = "retry_scheduled"
    dedupe = f"campaign:{campaign.id}:contact:{cc.contact_id}:attempt:{cc.attempts + 1}"
    if not db.scalar(select(Job).where(Job.workspace_id == call.workspace_id, Job.dedupe_key == dedupe)):
        db.add(
            Job(
                workspace_id=call.workspace_id,
                kind="dispatch_campaign_call",
                payload={
                    "campaign_id": campaign.id,
                    "campaign_contact_id": cc.id,
                    "contact_id": cc.contact_id,
                    "agent_version_id": campaign.agent_version_id,
                },
                status="queued",
                run_at=datetime.now(UTC) + timedelta(minutes=backoff_minutes),
                dedupe_key=dedupe,
            )
        )
    db.flush()
    return True
