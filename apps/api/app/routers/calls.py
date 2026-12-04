from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import WorkspaceContext, get_workspace_context, require_api_scope, require_roles
from app.core.errors import CosmivoError
from app.core.security import rate_limiter, verify_webhook_hmac
from app.db.models import (
    Agent,
    AgentVersion,
    Call,
    CallEvent,
    CallMessage,
    CallOutcome,
    CallTranscript,
    Contact,
    ContactConsent,
    Job,
    LeadEvent,
    WalletLedger,
    Workspace,
)
from app.db.session import get_db
from app.services.audit import record_audit_log
from app.services.billing import ensure_rate_snapshot, reserve_call_funds, settle_call_funds
from app.services.call_state import reconcile_provider_event, transition_call_status
from app.services.contacts import add_suppression, normalize_e164, upsert_contact
from app.services.dispatch_gate import evaluate_dispatch_gate
from app.services.idempotency import check_idempotency, save_idempotency_record
from app.services.storage import sign_private_object_url
from engine.adapters.registry import build_provider_bundle
from packages.database import COSMIVO_STORAGE_BUCKETS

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
    outcome = db.scalar(select(CallOutcome).where(CallOutcome.call_id == call.id))
    contact = db.get(Contact, call.contact_id) if call.contact_id else None
    version = db.get(AgentVersion, call.agent_version_id)
    agent = db.get(Agent, version.agent_id) if version else None
    settled = db.scalar(
        select(WalletLedger).where(
            WalletLedger.call_id == call.id,
            WalletLedger.workspace_id == call.workspace_id,
            WalletLedger.type == "settle",
        )
    )
    return {
        "id": call.id,
        "workspace_id": call.workspace_id,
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
        "disposition": outcome.disposition if outcome else "unresolved",
        "processing_status": outcome.processing_status if outcome else "pending",
        "review_required": outcome.review_required if outcome else False,
        "created_at": call.created_at.isoformat(),
    }


@router.get("/calls")
def list_calls(
    status: str | None = Query(default=None),
    direction: str | None = Query(default=None),
    campaign_id: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    stmt = select(Call).where(Call.workspace_id == ctx.workspace_id)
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
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    call = db.scalar(select(Call).where(Call.id == call_id, Call.workspace_id == ctx.workspace_id))
    if not call:
        raise CosmivoError(404, "CALL_NOT_FOUND", "Call record not found")

    segments = db.scalars(
        select(CallTranscript)
        .where(CallTranscript.call_id == call.id, CallTranscript.workspace_id == ctx.workspace_id)
        .order_by(CallTranscript.seq.asc())
    ).all()
    messages = db.scalars(
        select(CallMessage)
        .where(CallMessage.call_id == call.id, CallMessage.workspace_id == ctx.workspace_id)
        .order_by(CallMessage.seq.asc())
    ).all()
    outcome = db.scalar(select(CallOutcome).where(CallOutcome.call_id == call.id))
    events = db.scalars(
        select(CallEvent)
        .where(CallEvent.call_id == call.id, CallEvent.workspace_id == ctx.workspace_id)
        .order_by(CallEvent.occurred_at.asc())
    ).all()
    ledger = db.scalars(
        select(WalletLedger)
        .where(WalletLedger.call_id == call.id, WalletLedger.workspace_id == ctx.workspace_id)
        .order_by(WalletLedger.created_at.asc())
    ).all()

    outcome_payload = {
        "summary": outcome.summary if outcome else "",
        "disposition": outcome.disposition if outcome else "unresolved",
        "extraction": outcome.extraction if outcome else {},
        "extraction_valid": outcome.extraction_valid if outcome else True,
        "review_required": outcome.review_required if outcome else False,
        "review_reason": outcome.review_reason if outcome else None,
        "latency_metrics": outcome.latency_metrics if outcome else {},
        "processing_status": outcome.processing_status if outcome else "pending",
        "recording_enabled": bool(outcome and outcome.recording_key),
    }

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
        "messages": [
            {
                "id": msg.id,
                "seq": msg.seq,
                "role": msg.role,
                "content": msg.content,
                "metadata": msg.meta_json,
                "created_at": msg.created_at.isoformat(),
            }
            for msg in messages
        ],
        "outcome": outcome_payload,
        "artifact": outcome_payload,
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


@router.get("/calls/{call_id}/recording-url")
def get_call_recording_signed_url(
    call_id: str,
    expires_in: int = Query(default=300, ge=60, le=900),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    call = db.scalar(select(Call).where(Call.id == call_id, Call.workspace_id == ctx.workspace_id))
    if not call:
        raise CosmivoError(404, "CALL_NOT_FOUND", "Call record not found")
    outcome = db.scalar(
        select(CallOutcome).where(CallOutcome.call_id == call.id, CallOutcome.workspace_id == ctx.workspace_id)
    )
    if not outcome or not outcome.recording_key:
        raise CosmivoError(404, "RECORDING_NOT_AVAILABLE", "No recording stored for this call")

    bucket = outcome.recording_bucket or COSMIVO_STORAGE_BUCKETS["recordings"]
    signed_url = sign_private_object_url(
        settings=settings,
        bucket=bucket,
        workspace_id=ctx.workspace_id,
        object_path=outcome.recording_key,
        expires_in=expires_in,
    )
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="call.recording_url_issued",
        resource_type="call_outcome",
        resource_id=outcome.id,
        metadata={"call_id": call.id, "expires_in": expires_in},
    )
    db.commit()
    return {"call_id": call.id, "signed_url": signed_url, "expires_in": expires_in}


@router.post("/calls", status_code=201)
async def queue_outbound_call(
    body: QueueOutboundCallRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """FR-11: Queue & dispatch approved outbound single call through Mandatory Dispatch Gate."""
    workspace = db.get(Workspace, ctx.workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    agent = db.scalar(select(Agent).where(Agent.id == body.agent_id, Agent.workspace_id == ctx.workspace_id))
    if not agent:
        raise CosmivoError(404, "AGENT_NOT_FOUND", "AI Employee not found")
    if not agent.published_version_id:
        raise CosmivoError(
            409, "AGENT_NOT_PUBLISHED", "Publish an immutable AI Employee version before calling"
        )
    version = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == agent.published_version_id,
            AgentVersion.workspace_id == ctx.workspace_id,
        )
    )
    if not version:
        raise CosmivoError(404, "AGENT_VERSION_NOT_FOUND", "Published agent version not found")

    if body.contact_id:
        contact = db.scalar(
            select(Contact).where(Contact.id == body.contact_id, Contact.workspace_id == ctx.workspace_id)
        )
        if not contact:
            raise CosmivoError(404, "CONTACT_NOT_FOUND", "Contact not found")
    elif body.phone_e164:
        contact = upsert_contact(
            db,
            workspace_id=ctx.workspace_id,
            phone=body.phone_e164,
            name=body.contact_name,
            source="single_outbound",
        )
        if body.consent_purpose and body.consent_evidence_ref:
            db.add(
                ContactConsent(
                    workspace_id=ctx.workspace_id,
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
        workspace=workspace,
        agent_version=version,
        contact=contact,
        bypass_window_check=bypass,
    )
    if not gate.allowed:
        status_code = 402 if gate.reason_code == "INSUFFICIENT_CREDITS" else 403
        raise CosmivoError(status_code, gate.reason_code or "DISPATCH_BLOCKED", gate.reason_message or "Blocked")

    rate_snap = ensure_rate_snapshot(
        db,
        workspace_id=ctx.workspace_id,
        rate_paise_per_minute=gate.rate_paise_per_minute,
        created_by=ctx.actor_id,
    )
    call = Call(
        workspace_id=ctx.workspace_id,
        contact_id=contact.id,
        agent_version_id=version.id,
        campaign_id=None,
        direction="outbound",
        status="queued",
        rate_snapshot_id=rate_snap.id,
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
        workspace_id=ctx.workspace_id,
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
            metadata={"workspace_id": ctx.workspace_id, "agent_version_id": version.id},
        )
        call.provider_call_id = dial_res.provider_call_id
        call.provider_metadata = {**(call.provider_metadata or {}), **dial_res.metadata, "mode": dial_res.mode}
        transition_call_status(call, "dialing")
    except Exception as exc:
        transition_call_status(call, "failed", failure_reason=type(exc).__name__)
        settle_call_funds(
            db,
            workspace_id=ctx.workspace_id,
            call_id=call.id,
            reserved_paise=gate.max_cost_paise,
            actual_charge_paise=0,
            idempotency_key=f"settle:{call.id}",
            billable_seconds=0,
            rate_paise_per_minute=gate.rate_paise_per_minute,
            rate_snapshot_id=rate_snap.id,
        )
        db.commit()
        raise CosmivoError(503, "TELEPHONY_UNAVAILABLE", "Telephony provider failed to place call") from exc

    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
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
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
) -> dict:
    call = db.scalar(select(Call).where(Call.id == call_id, Call.workspace_id == ctx.workspace_id))
    if not call:
        raise CosmivoError(404, "CALL_NOT_FOUND", "Call not found")
    if not call.contact_id:
        raise CosmivoError(409, "NO_CONTACT_ATTACHED", "Browser test sessions have no contact phone number")
    contact = db.get(Contact, call.contact_id)
    if not contact:
        raise CosmivoError(404, "CONTACT_NOT_FOUND", "Contact not found")

    suppression, cancelled = add_suppression(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        phone=contact.phone_e164,
        reason=body.reason,
    )
    return {"suppressed": True, "suppression_id": suppression.id, "cancelled_queued_calls": cancelled}


@router.get("/leads/instant")
def list_instant_leads(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    leads = db.scalars(
        select(LeadEvent)
        .where(LeadEvent.workspace_id == ctx.workspace_id)
        .order_by(LeadEvent.created_at.desc())
        .limit(limit)
    ).all()
    if leads:
        job_ids = [lead.job_id for lead in leads if lead.job_id]
        jobs_map = (
            {j.id: j for j in db.scalars(select(Job).where(Job.id.in_(job_ids))).all()}
            if job_ids
            else {}
        )
        items = [
            {
                "id": lead.id,
                "job_id": lead.job_id,
                "status": jobs_map[lead.job_id].status if lead.job_id in jobs_map else lead.status,
                "external_event_id": lead.external_event_id,
                "agent_id": lead.agent_id,
                "contact_id": lead.contact_id,
                "attempts": jobs_map[lead.job_id].attempts if lead.job_id in jobs_map else 0,
                "last_error": jobs_map[lead.job_id].last_error if lead.job_id in jobs_map else None,
                "created_at": lead.created_at.isoformat(),
            }
            for lead in leads
        ]
        return {"items": items, "total": len(items)}

    jobs = db.scalars(
        select(Job)
        .where(Job.workspace_id == ctx.workspace_id, Job.kind == "dispatch_instant_lead")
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
    ctx: WorkspaceContext = Depends(require_api_scope("leads:write")),
    db: Session = Depends(get_db),
) -> dict:
    """FR-12: Idempotent instant lead webhook ingestion returning 202 queued or 409 conflict."""
    rate_limiter.check(f"instant_lead:{ctx.workspace_id}", limit=120, window_seconds=60)
    idem_key = (idempotency_key or "").strip() or f"event:{body.external_event_id.strip()}"

    payload_dict = body.model_dump()
    existing_idem, req_hash = check_idempotency(
        db,
        workspace_id=ctx.workspace_id,
        route="/v1/leads/instant",
        key=idem_key,
        request_payload=payload_dict,
    )
    if existing_idem:
        return existing_idem.response

    ext_id = body.external_event_id.strip()
    dedupe_key = f"instant_lead:{ext_id}"
    existing_job = db.scalar(
        select(Job).where(Job.workspace_id == ctx.workspace_id, Job.dedupe_key == dedupe_key)
    )
    if existing_job:
        response_payload = {
            "job_id": existing_job.id,
            "status": existing_job.status,
            "external_event_id": ext_id,
            "duplicate": True,
        }
        save_idempotency_record(
            db,
            workspace_id=ctx.workspace_id,
            route="/v1/leads/instant",
            key=idem_key,
            request_hash=req_hash,
            status_code=202,
            response=response_payload,
        )
        db.commit()
        return response_payload

    agent = db.scalar(
        select(Agent).where(Agent.id == body.agent_id, Agent.workspace_id == ctx.workspace_id)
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
        workspace_id=ctx.workspace_id,
        phone=phone_e164,
        name=body.name,
        source="instant_lead_webhook",
        fields=body.fields,
    )
    db.add(
        ContactConsent(
            workspace_id=ctx.workspace_id,
            contact_id=contact.id,
            purpose="instant_lead_followup",
            status="granted",
            evidence_ref=body.consent_reference.strip(),
        )
    )
    db.flush()

    lead_event = LeadEvent(
        workspace_id=ctx.workspace_id,
        external_event_id=ext_id,
        agent_id=agent.id,
        contact_id=contact.id,
        consent_reference=body.consent_reference.strip(),
        payload=payload_dict,
        status="queued",
    )
    db.add(lead_event)
    db.flush()

    job = Job(
        workspace_id=ctx.workspace_id,
        kind="dispatch_instant_lead",
        payload={
            "lead_event_id": lead_event.id,
            "external_event_id": ext_id,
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
    lead_event.job_id = job.id

    response_payload = {
        "lead_event_id": lead_event.id,
        "job_id": job.id,
        "status": "queued",
        "external_event_id": ext_id,
        "contact_id": contact.id,
        "duplicate": False,
    }
    save_idempotency_record(
        db,
        workspace_id=ctx.workspace_id,
        route="/v1/leads/instant",
        key=idem_key,
        request_hash=req_hash,
        status_code=202,
        response=response_payload,
    )
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="lead.instant_queued",
        resource_type="lead_event",
        resource_id=lead_event.id,
        metadata={"external_event_id": ext_id, "job_id": job.id},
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
