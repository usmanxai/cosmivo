from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.db.models import (
    Call,
    CallEvent,
    CallOutcome,
    CallTranscript,
    CampaignContact,
    Job,
    OutboxEvent,
)
from app.services.billing import calculate_call_charge_paise, settle_call_funds
from engine.adapters.base import NormalizedCallEvent
from engine.pipeline.extraction import extract_and_summarize_call

TERMINAL_CALL_STATUSES = {"completed", "canceled", "blocked", "busy", "no_answer", "failed"}

ALLOWED_CALL_TRANSITIONS: dict[str, set[str]] = {
    "queued": {"reserved", "blocked", "canceled", "failed"},
    "reserved": {"dialing", "blocked", "canceled", "failed"},
    "dialing": {"ringing", "connected", "completed", "busy", "no_answer", "failed", "canceled"},
    "ringing": {"connected", "completed", "busy", "no_answer", "failed", "canceled"},
    "connected": {"completed", "failed"},
    "completed": set(),
    "canceled": set(),
    "blocked": set(),
    "busy": set(),
    "no_answer": set(),
    "failed": set(),
}


def can_transition_call(current_status: str, target_status: str) -> bool:
    if current_status == target_status:
        return True
    return target_status in ALLOWED_CALL_TRANSITIONS.get(current_status, set())


def transition_call_status(
    call: Call,
    target_status: str,
    *,
    failure_reason: str | None = None,
    connected_seconds: int | None = None,
    occurred_at: datetime | None = None,
) -> bool:
    """Apply monotonic transition matrix (FR-16). Returns False if out-of-order/terminal ignored."""
    if call.status in TERMINAL_CALL_STATUSES:
        return False
    if not can_transition_call(call.status, target_status):
        return False

    now = occurred_at or datetime.now(UTC)
    call.status = target_status
    if target_status == "dialing" and not call.started_at:
        call.started_at = now
    if target_status == "connected" and not call.connected_at:
        call.connected_at = now
    if target_status in TERMINAL_CALL_STATUSES:
        call.ended_at = now
        if failure_reason:
            call.failure_reason = failure_reason
        if target_status == "completed":
            if connected_seconds is not None:
                call.billable_seconds = max(0, connected_seconds)
            elif call.connected_at:
                conn_dt = call.connected_at
                if conn_dt.tzinfo is None:
                    conn_dt = conn_dt.replace(tzinfo=UTC)
                end_dt = now if now.tzinfo else now.replace(tzinfo=UTC)
                call.billable_seconds = max(0, int((end_dt - conn_dt).total_seconds()))
        else:
            call.billable_seconds = 0
    return True


def reconcile_provider_event(
    db: Session,
    *,
    event: NormalizedCallEvent,
    agent_config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Deduplicate provider event and update call state + settlement atomically (FR-16, FR-32)."""
    existing_event = db.scalar(
        select(CallEvent).where(
            CallEvent.provider == event.provider,
            CallEvent.provider_event_id == event.provider_event_id,
        )
    )
    if existing_event:
        return {"duplicate": True, "call_id": existing_event.call_id, "applied": False}

    call = db.scalar(select(Call).where(Call.provider_call_id == event.provider_call_id))
    if not call:
        raise CosmivoError(404, "CALL_NOT_FOUND", "Provider call reference not found")

    db.add(
        CallEvent(
            workspace_id=call.workspace_id,
            call_id=call.id,
            provider_event_id=event.provider_event_id,
            provider=event.provider,
            event_type=event.normalized_status,
            occurred_at=event.occurred_at,
            payload=event.payload,
        )
    )

    applied = transition_call_status(
        call,
        event.normalized_status,
        failure_reason=event.failure_reason,
        connected_seconds=event.connected_seconds,
        occurred_at=event.occurred_at,
    )

    if applied and call.status in TERMINAL_CALL_STATUSES and call.direction != "browser_test":
        snapshot = call.rate_snapshot or {}
        reserved = int(snapshot.get("reserved_paise", 0))
        rate_per_min = int(snapshot.get("rate_paise_per_minute", 500))
        charge = (
            calculate_call_charge_paise(call.billable_seconds, rate_per_min)
            if call.status == "completed"
            else 0
        )
        if reserved > 0:
            settle_call_funds(
                db,
                workspace_id=call.workspace_id,
                call_id=call.id,
                reserved_paise=reserved,
                actual_charge_paise=charge,
                idempotency_key=f"settle:{call.id}",
                billable_seconds=call.billable_seconds,
                rate_paise_per_minute=rate_per_min,
                rate_snapshot_id=call.rate_snapshot_id,
            )

        if call.campaign_id and call.contact_id:
            cc = db.scalar(
                select(CampaignContact).where(
                    CampaignContact.workspace_id == call.workspace_id,
                    CampaignContact.campaign_id == call.campaign_id,
                    CampaignContact.contact_id == call.contact_id,
                )
            )
            if cc and cc.state not in {"suppressed", "canceled"}:
                cc.state = "completed" if call.status == "completed" else "failed"
                if call.failure_reason:
                    cc.last_error = call.failure_reason

        dedupe = f"postprocess:{call.id}"
        if not db.scalar(select(Job).where(Job.workspace_id == call.workspace_id, Job.dedupe_key == dedupe)):
            db.add(
                Job(
                    workspace_id=call.workspace_id,
                    kind="postprocess_call",
                    payload={"call_id": call.id},
                    status="queued",
                    dedupe_key=dedupe,
                )
            )

        db.add(
            OutboxEvent(
                workspace_id=call.workspace_id,
                topic="call.completed" if call.status == "completed" else "call.failed",
                aggregate_type="call",
                aggregate_id=call.id,
                payload={
                    "call_id": call.id,
                    "workspace_id": call.workspace_id,
                    "status": call.status,
                    "billable_seconds": call.billable_seconds,
                    "charge_paise": charge,
                },
                status="pending",
            )
        )

        if agent_config is not None:
            run_postprocess_for_call(db, call=call, agent_config=agent_config)

    db.commit()
    return {"duplicate": False, "call_id": call.id, "applied": applied, "status": call.status}


def run_postprocess_for_call(
    db: Session,
    *,
    call: Call,
    agent_config: dict[str, Any],
    latency_metrics: dict[str, Any] | None = None,
    explicit_opt_out: bool = False,
) -> CallOutcome:
    segments = db.scalars(
        select(CallTranscript)
        .where(CallTranscript.call_id == call.id, CallTranscript.workspace_id == call.workspace_id)
        .order_by(CallTranscript.seq.asc())
    ).all()
    seg_dicts = [
        {"speaker": s.speaker, "text": s.text, "is_partial": s.is_partial} for s in segments
    ]
    result = extract_and_summarize_call(
        transcript_segments=seg_dicts,
        agent_config=agent_config,
        call_status=call.status,
        explicit_opt_out=explicit_opt_out,
    )
    outcome = db.scalar(
        select(CallOutcome).where(CallOutcome.call_id == call.id, CallOutcome.workspace_id == call.workspace_id)
    )
    proc_status = "review_required" if result.review_required else "completed"
    if outcome:
        outcome.summary = result.summary
        outcome.disposition = result.disposition
        outcome.extraction = result.extraction
        outcome.extraction_valid = result.valid
        outcome.review_required = result.review_required
        outcome.review_reason = result.review_reason
        if latency_metrics is not None:
            outcome.latency_metrics = latency_metrics
        outcome.processing_status = proc_status
    else:
        outcome = CallOutcome(
            workspace_id=call.workspace_id,
            call_id=call.id,
            recording_bucket=None,
            recording_key=None,
            summary=result.summary,
            disposition=result.disposition,
            extraction=result.extraction,
            extraction_valid=result.valid,
            review_required=result.review_required,
            review_reason=result.review_reason,
            latency_metrics=latency_metrics or {},
            processing_status=proc_status,
        )
        db.add(outcome)
    db.flush()
    return outcome
