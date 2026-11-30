from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import TenantContext, get_tenant_context, require_api_scope, require_roles
from app.core.errors import CosmivoError
from app.core.security import rate_limiter, verify_webhook_hmac
from app.db.models import (
    Agent,
    AgentVersion,
    Call,
    CallArtifact,
    CallEvent,
    Consent,
    Contact,
    Job,
    LedgerEntry,
    Tenant,
    TranscriptSegment,
)
from app.db.session import get_db
from app.services.audit import record_audit_log
from app.services.billing import reserve_call_funds, settle_call_funds
from app.services.call_state import reconcile_provider_event, transition_call_status
from app.services.contacts import add_suppression, normalize_e164, upsert_contact
from app.services.dispatch_gate import evaluate_dispatch_gate
from app.services.idempotency import check_idempotency, save_idempotency_record
from engine.adapters.registry import build_provider_bundle

router = APIRouter(tags=["Calls, Instant Leads & Webhooks"])


class QueueOutboundCallRequest(BaseModel):
    agent_id: str
    contact_id: str | None = None
    phone_e164: str | None = None
    contact_name: str = ""
    consent_purpose: str | None = None
    consent_evidence_ref: str | None = None
    bypass_window_for_test: bool = False


class InstantLeadRequest(BaseModel):
    external_event_id: str = Field(min_length=2, max_length=160)
    phone_e164: str = Field(min_length=7, max_length=32)
    agent_id: str
    consent_reference: str = Field(min_length=2, max_length=300)
    name: str = Field(default="", max_length=200)
    fields: dict[str, Any] = Field(default_factory=dict)


class OptOutCallRequest(BaseModel):
    reason: str = Field(default="caller_requested_opt_out", max_length=300)


def _serialize_call_summary(db: Session, call: Call) -> dict[str, Any]:
    artifact = db.scalar(select(CallArtifact).where(CallArtifact.call_id == call.id))
    contact = db.get(Contact, call.contact_id) if call.contact_id else None
    version = db.get(AgentVersion, call.agent_version_id)
    agent = db.get(Agent, version.agent_id) if version else None
    settled = db.scalar(
        select(LedgerEntry).where(
            LedgerEntry.call_id == call.id,
            LedgerEntry.tenant_id == call.tenant_id,
            LedgerEntry.type == "settle",
        )
    )
    return {
        "id": call.id,
        "tenant_id": call.tenant_id,
        "contact_id": call.contact_id,
        "contact_name": contact.name if contact else None,
        "contact_phone": contact.phone_e164 if contact else None,
        "agent_id": agent.id if agent else None,
        "agent_name": agent.name if agent else None,
        "agent_version_id": call.agent_version_id,
        "agent_version_number": version.version if version else None,
        "campaign_id": call.campaign_id,
        "provider_call_id": call.provider_call_id,
        "direction": call.direction,
        "status": call.status,
        "failure_reason": call.failure_reason,
        "started_at": call.started_at.isoformat() if call.started_at else None,
        "connected_at": call.connected_at.isoformat() if call.connected_at else None,
        "ended_at": call.ended_at.isoformat() if call.ended_at else None,
        "billable_seconds": call.billable_seconds,
        "charge_paise": settled.amount_paise if settled else 0,
        "disposition": artifact.disposition if artifact else "unresolved",
        "processing_status": artifact.processing_status if artifact else "pending",
        "review_required": artifact.review_required if artifact else False,
        "created_at": call.created_at.isoformat(),
    }


@router.get("/calls")
def list_calls(
    status: str | None = Query(default=None),
    direction: str | None = Query(default=None),
    campaign_id: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    ctx: TenantContext = Depends(get_tenant_context),
    db: Session = Depends(get_db),
) -> dict:
    stmt = select(Call).where(Call.tenant_id == ctx.tenant_id)
    if status:
        stmt = stmt.where(Call.status == status)
    if direction:
        stmt = stmt.where(Call.direction == direction)
    if campaign_id:
        stmt = stmt.where(Call.campaign_id == campaign_id)
    rows = db.scalars(stmt.order_by(Call.created_at.desc()).limit(limit)).all()
    items = [_serialize_call_summary(db, c) for c in rows]
    return {"items": items, "total": len(items)}


@router.get("/calls/{call_id}")
def get_call_detail(
    call_id: str,
    ctx: TenantContext = Depends(get_tenant_context),
    db: Session = Depends(get_db),
) -> dict:
    call = db.scalar(select(Call).where(Call.id == call_id, Call.tenant_id == ctx.tenant_id))
    if not call:
        raise CosmivoError(404, "CALL_NOT_FOUND", "Call record not found")

    segments = db.scalars(
        select(TranscriptSegment)
        .where(TranscriptSegment.call_id == call.id, TranscriptSegment.tenant_id == ctx.tenant_id)
        .order_by(TranscriptSegment.seq.asc())
    ).all()
    artifact = db.scalar(select(CallArtifact).where(CallArtifact.call_id == call.id))
    events = db.scalars(
        select(CallEvent)
        .where(CallEvent.call_id == call.id, CallEvent.tenant_id == ctx.tenant_id)
        .order_by(CallEvent.occurred_at.asc())
    ).all()
    ledger = db.scalars(
        select(LedgerEntry)
        .where(LedgerEntry.call_id == call.id, LedgerEntry.tenant_id == ctx.tenant_id)
        .order_by(LedgerEntry.created_at.asc())
    ).all()

    summary = _serialize_call_summary(db, call)
    return {
        **summary,
        "rate_snapshot": call.rate_snapshot,
        "provider_metadata": call.provider_metadata,
        "transcript": [
            {
                "id": seg.id,
                "seq": seg.seq,
                "speaker": seg.speaker,
                "text": seg.text,
                "is_partial": seg.is_partial,
                "start_ms": seg.start_ms,
                "end_ms": seg.end_ms,
            }
            for seg in segments
        ],
        "artifact": {
            "summary": artifact.summary if artifact else "",
            "disposition": artifact.disposition if artifact else "unresolved",
            "extraction": artifact.extraction if artifact else {},
            "extraction_valid": artifact.extraction_valid if artifact else True,
            "review_required": artifact.review_required if artifact else False,
            "review_reason": artifact.review_reason if artifact else None,
            "latency_metrics": artifact.latency_metrics if artifact else {},
            "processing_status": artifact.processing_status if artifact else "pending",
            "recording_enabled": bool(artifact and artifact.recording_key),
        },
        "events": [
            {
                "id": ev.id,
                "provider": ev.provider,
                "provider_event_id": ev.provider_event_id,
                "event_type": ev.event_type,
                "occurred_at": ev.occurred_at.isoformat(),
            }
            for ev in events
        ],
        "usage_ledger": [
            {
                "id": le.id,
                "type": le.type,
                "amount_paise": le.amount_paise,
                "reference": le.reference,
                "created_at": le.created_at.isoformat(),
            }
            for le in ledger
        ],
    }


@router.post("/calls", status_code=201)
async def queue_outbound_call(
    body: QueueOutboundCallRequest,
    ctx: TenantContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """FR-11: Queue & dispatch approved outbound single call through Mandatory Dispatch Gate."""
    tenant = db.get(Tenant, ctx.tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    agent = db.scalar(select(Agent).where(Agent.id == body.agent_id, Agent.tenant_id == ctx.tenant_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    if not agent.published_version_id:
        raise CosmivoError(
            409, "AGENT_NOT_PUBLISHED", "Publish an immutable AI Employee version before calling"
        )
    version = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == agent.published_version_id,
            AgentVersion.tenant_id == ctx.tenant_id,
        )
    )
    if not version:
        raise CosmivoError(404, "AGENT_VERSION_NOT_FOUND", "Published agent version not found")

    if body.contact_id:
        contact = db.scalar(
            select(Contact).where(Contact.id == body.contact_id, Contact.tenant_id == ctx.tenant_id)
        )
        if not contact:
            raise CosmivoError(404, "CONTACT_NOT_FOUND", "Contact not found")
    elif body.phone_e164:
        contact = upsert_contact(
            db,
            tenant_id=ctx.tenant_id,
            phone=body.phone_e164,
            name=body.contact_name,
            source="single_outbound",
        )
        if body.consent_purpose and body.consent_evidence_ref:
            db.add(
                Consent(
                    tenant_id=ctx.tenant_id,
                    contact_id=contact.id,
                    purpose=body.consent_purpose,
                    status="granted",
                    evidence_ref=body.consent_evidence_ref,
                )
            )
            db.flush()
    else:
        raise CosmivoError(422, "VALIDATION_ERROR", "Provide either contact_id or phone_e164")

    bypass = body.bypass_window_for_test and settings.cosmivo_env in {"development", "test"}
    gate = evaluate_dispatch_gate(
        db,
        settings=settings,
        tenant=tenant,
        agent_version=version,
        contact=contact,
        bypass_window_check=bypass,
    )
    if not gate.allowed:
        status_code = 402 if gate.reason_code == "INSUFFICIENT_CREDITS" else 403
        raise CosmivoError(status_code, gate.reason_code or "DISPATCH_BLOCKED", gate.reason_message or "Blocked")

    call = Call(
        tenant_id=ctx.tenant_id,
        contact_id=contact.id,
        agent_version_id=version.id,
        campaign_id=None,
        direction="outbound",
        status="queued",
        rate_snapshot={
            "rate_paise_per_minute": gate.rate_paise_per_minute,
            "reserved_paise": gate.max_cost_paise,
            "mode": gate.provider_mode,
        },
        provider_metadata={"requested_by": ctx.actor_id},
    )
    db.add(call)
    db.flush()

    reserve_call_funds(
        db,
        tenant_id=ctx.tenant_id,
        call_id=call.id,
        amount_paise=gate.max_cost_paise,
        idempotency_key=f"reserve:{call.id}",
    )
    transition_call_status(call, "reserved")
    db.flush()

    bundle = build_provider_bundle(settings)
    try:
        dial_res = await bundle.telephony.dial(
            call_id=call.id,
            to_e164=contact.phone_e164,
            from_e164=gate.from_e164 or "+918000000000",
            callback_url=f"{settings.cosmivo_base_url}/v1/webhooks/telephony/{gate.provider_mode}",
            metadata={"tenant_id": ctx.tenant_id, "agent_version_id": version.id},
        )
        call.provider_call_id = dial_res.provider_call_id
        call.provider_metadata = {**(call.provider_metadata or {}), **dial_res.metadata, "mode": dial_res.mode}
        transition_call_status(call, "dialing")
    except Exception as exc:
        transition_call_status(call, "failed", failure_reason=type(exc).__name__)
        settle_call_funds(
            db,
            tenant_id=ctx.tenant_id,
            call_id=call.id,
            reserved_paise=gate.max_cost_paise,
            actual_charge_paise=0,
            idempotency_key=f"settle:{call.id}",
        )
        db.commit()
        raise CosmivoError(503, "TELEPHONY_UNAVAILABLE", "Telephony provider failed to place call") from exc

    record_audit_log(
        db,
        tenant_id=ctx.tenant_id,
        actor_id=ctx.actor_id,
        action="call.outbound_dispatched",
        resource_type="call",
        resource_id=call.id,
        metadata={"agent_version_id": version.id, "mode": gate.provider_mode},
    )
    db.commit()
    db.refresh(call)
    return _serialize_call_summary(db, call)


@router.post("/calls/{call_id}/opt-out")
def opt_out_call_contact(
    call_id: str,
    body: OptOutCallRequest,
    ctx: TenantContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
) -> dict:
    call = db.scalar(select(Call).where(Call.id == call_id, Call.tenant_id == ctx.tenant_id))
    if not call:
        raise CosmivoError(404, "CALL_NOT_FOUND", "Call not found")
    if not call.contact_id:
        raise CosmivoError(409, "NO_CONTACT_ATTACHED", "Browser test sessions have no contact phone number")
    contact = db.get(Contact, call.contact_id)
    if not contact:
        raise CosmivoError(404, "CONTACT_NOT_FOUND", "Contact not found")

    suppression, cancelled = add_suppression(
        db,
        tenant_id=ctx.tenant_id,
        actor_id=ctx.actor_id,
        phone=contact.phone_e164,
        reason=body.reason,
    )
    return {"suppressed": True, "suppression_id": suppression.id, "cancelled_queued_calls": cancelled}


@router.get("/leads/instant")
def list_instant_leads(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: TenantContext = Depends(get_tenant_context),
    db: Session = Depends(get_db),
) -> dict:
    jobs = db.scalars(
        select(Job)
        .where(Job.tenant_id == ctx.tenant_id, Job.kind == "dispatch_instant_lead")
        .order_by(Job.created_at.desc())
        .limit(limit)
    ).all()
    items = [
        {
            "job_id": j.id,
            "status": j.status,
            "external_event_id": (j.payload or {}).get("external_event_id"),
            "agent_id": (j.payload or {}).get("agent_id"),
            "attempts": j.attempts,
            "last_error": j.last_error,
            "created_at": j.created_at.isoformat(),
        }
        for j in jobs
    ]
    return {"items": items, "total": len(items)}


@router.post("/leads/instant", status_code=202)
def ingest_instant_lead(
    body: InstantLeadRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: TenantContext = Depends(require_api_scope("leads:write")),
    db: Session = Depends(get_db),
) -> dict:
    """FR-12: Idempotent instant lead webhook ingestion returning 202 queued or 409 conflict."""
    rate_limiter.check(f"instant_lead:{ctx.tenant_id}", limit=120, window_seconds=60)
    idem_key = (idempotency_key or "").strip() or f"event:{body.external_event_id.strip()}"

    payload_dict = body.model_dump()
    existing_idem, req_hash = check_idempotency(
        db,
        tenant_id=ctx.tenant_id,
        route="/v1/leads/instant",
        key=idem_key,
        request_payload=payload_dict,
    )
    if existing_idem:
        return existing_idem.response

    # Deduplicate by external_event_id even across different Idempotency-Key headers
    dedupe_key = f"instant_lead:{body.external_event_id.strip()}"
    existing_job = db.scalar(
        select(Job).where(Job.tenant_id == ctx.tenant_id, Job.dedupe_key == dedupe_key)
    )
    if existing_job:
        response_payload = {
            "job_id": existing_job.id,
            "status": existing_job.status,
            "external_event_id": body.external_event_id,
            "duplicate": True,
        }
        save_idempotency_record(
            db,
            tenant_id=ctx.tenant_id,
            route="/v1/leads/instant",
            key=idem_key,
            request_hash=req_hash,
            status_code=202,
            response=response_payload,
        )
        db.commit()
        return response_payload

    agent = db.scalar(
        select(Agent).where(Agent.id == body.agent_id, Agent.tenant_id == ctx.tenant_id)
    )
    if not agent or not agent.published_version_id:
        raise CosmivoError(
            422,
            "AGENT_NOT_PUBLISHED",
            "Target AI Employee must exist in workspace and have a published immutable version",
        )

    phone_e164 = normalize_e164(body.phone_e164)
    contact = upsert_contact(
        db,
        tenant_id=ctx.tenant_id,
        phone=phone_e164,
        name=body.name,
        source="instant_lead_webhook",
        fields=body.fields,
    )
    db.add(
        Consent(
            tenant_id=ctx.tenant_id,
            contact_id=contact.id,
            purpose="instant_lead_followup",
            status="granted",
            evidence_ref=body.consent_reference.strip(),
        )
    )
    db.flush()

    job = Job(
        tenant_id=ctx.tenant_id,
        kind="dispatch_instant_lead",
        payload={
            "external_event_id": body.external_event_id.strip(),
            "contact_id": contact.id,
            "phone_e164": phone_e164,
            "agent_id": agent.id,
            "agent_version_id": agent.published_version_id,
        },
        status="queued",
        dedupe_key=dedupe_key,
    )
    db.add(job)
    db.flush()

    response_payload = {
        "job_id": job.id,
        "status": "queued",
        "external_event_id": body.external_event_id.strip(),
        "contact_id": contact.id,
        "duplicate": False,
    }
    save_idempotency_record(
        db,
        tenant_id=ctx.tenant_id,
        route="/v1/leads/instant",
        key=idem_key,
        request_hash=req_hash,
        status_code=202,
        response=response_payload,
    )
    record_audit_log(
        db,
        tenant_id=ctx.tenant_id,
        actor_id=ctx.actor_id,
        action="lead.instant_queued",
        resource_type="job",
        resource_id=job.id,
        metadata={"external_event_id": body.external_event_id.strip()},
    )
    db.commit()
    return response_payload


@router.post("/webhooks/telephony/{provider}")
async def telephony_webhook(
    provider: str,
    request: Request,
    x_cosmivo_signature: str | None = Header(default=None, alias="X-Cosmivo-Signature"),
    x_cosmivo_timestamp: str | None = Header(default=None, alias="X-Cosmivo-Timestamp"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """PRD Section 12 & FR-16: Verify signature over raw body & reconcile monotonically."""
    raw_body = await request.body()
    bundle = build_provider_bundle(settings)

    if provider not in {"sandbox", "exotel"}:
        raise CosmivoError(404, "UNKNOWN_PROVIDER", f"Unsupported telephony provider '{provider}'")

    secret = settings.exotel_webhook_secret or "sandbox-telephony-secret"
    if not verify_webhook_hmac(
        raw_body=raw_body,
        signature_header=x_cosmivo_signature,
        secret=secret,
        timestamp_header=x_cosmivo_timestamp,
    ):
        raise CosmivoError(401, "INVALID_WEBHOOK_SIGNATURE", "Webhook signature verification failed")

    payload = await request.json()
    normalized = bundle.telephony.normalize_status(payload)
    normalized.provider = provider
    call = db.scalar(select(Call).where(Call.provider_call_id == normalized.provider_call_id))
    agent_cfg = None
    if call:
        ver = db.get(AgentVersion, call.agent_version_id)
        agent_cfg = ver.config if ver else None
    result = reconcile_provider_event(db, event=normalized, agent_config=agent_cfg)
    return {"acknowledged": True, **result}


@router.post("/webhooks/payments/razorpay")
async def razorpay_webhook_guard(
    request: Request,
    x_razorpay_signature: str | None = Header(default=None, alias="X-Razorpay-Signature"),
    settings: Settings = Depends(get_settings),
) -> dict:
    """P1 payment webhook signature guard (FR-34)."""
    raw_body = await request.body()
    if not verify_webhook_hmac(
        raw_body=raw_body,
        signature_header=x_razorpay_signature,
        secret=settings.razorpay_webhook_secret or "unconfigured-razorpay-secret",
        timestamp_header=None,
    ):
        raise CosmivoError(401, "INVALID_WEBHOOK_SIGNATURE", "Razorpay signature verification failed")
    return {
        "acknowledged": False,
        "status": "p1_unavailable",
        "message": "Self-service Razorpay wallet top-ups activate in P1 commercial phase.",
    }
