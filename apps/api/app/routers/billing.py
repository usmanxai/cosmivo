from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.errors import CosmivoError
from app.db.models import Call, CallOutcome, UsageRecord, Wallet, WalletLedger
from app.db.session import get_db

router = APIRouter(tags=["Wallet, Ledger & Analytics"])


@router.get("/wallet")
def get_wallet(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    wallet = db.scalar(
        select(Wallet).where(Wallet.workspace_id == ctx.workspace_id, Wallet.currency == "INR")
    )
    if not wallet:
        wallet = Wallet(workspace_id=ctx.workspace_id, currency="INR", available_paise=0, reserved_paise=0)
        db.add(wallet)
        db.commit()
        db.refresh(wallet)

    rate = int(
        (ctx.workspace_settings or {}).get(
            "rate_paise_per_minute", settings.cosmivo_default_rate_paise_per_min
        )
    )
    return {
        "id": wallet.id,
        "workspace_id": wallet.workspace_id,
        "currency": wallet.currency,
        "available_paise": wallet.available_paise,
        "reserved_paise": wallet.reserved_paise,
        "rate_paise_per_minute": rate,
        "billing_mode": "manual_pilot_credits",
        "updated_at": wallet.updated_at.isoformat(),
    }


@router.get("/ledger")
def list_ledger_entries(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(
        select(WalletLedger)
        .where(WalletLedger.workspace_id == ctx.workspace_id)
        .order_by(WalletLedger.created_at.desc())
        .limit(limit)
    ).all()
    items = [
        {
            "id": row.id,
            "workspace_id": row.workspace_id,
            "wallet_id": row.wallet_id,
            "call_id": row.call_id,
            "type": row.type,
            "amount_paise": row.amount_paise,
            "idempotency_key": row.idempotency_key,
            "reference": row.reference,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return {"items": items, "total": len(items)}


@router.get("/usage-records")
def list_usage_records(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(
        select(UsageRecord)
        .where(UsageRecord.workspace_id == ctx.workspace_id)
        .order_by(UsageRecord.settled_at.desc())
        .limit(limit)
    ).all()
    items = [
        {
            "id": u.id,
            "workspace_id": u.workspace_id,
            "call_id": u.call_id,
            "wallet_id": u.wallet_id,
            "billable_seconds": u.billable_seconds,
            "rate_paise_per_minute": u.rate_paise_per_minute,
            "amount_paise": u.amount_paise,
            "currency": u.currency,
            "settled_at": u.settled_at.isoformat(),
        }
        for u in rows
    ]
    return {"items": items, "total": len(items)}


@router.post("/payments/orders")
def create_payment_order_p1(
    _: WorkspaceContext = Depends(get_workspace_context),
) -> dict:
    """FR-34 is P1 commercial scope; explicitly unavailable in P0 pilot."""
    raise CosmivoError(
        501,
        "P1_FEATURE_UNAVAILABLE",
        "Self-service Razorpay top-up orders are scheduled for P1 commercial release.",
    )


@router.get("/analytics/overview")
def analytics_overview(
    days: int = Query(default=30, ge=1, le=90),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """FR-24: Metrics strictly derived from persisted call records and finalized ledger."""
    since = datetime.now(UTC) - timedelta(days=days)
    calls = db.scalars(
        select(Call).where(Call.workspace_id == ctx.workspace_id, Call.created_at >= since)
    ).all()

    total_calls = len(calls)
    pstn_calls = sum(1 for c in calls if c.direction != "browser_test")
    browser_tests = sum(1 for c in calls if c.direction == "browser_test")
    connected_seconds = sum(int(c.billable_seconds or 0) for c in calls if c.direction != "browser_test")

    status_counts: dict[str, int] = {}
    for c in calls:
        status_counts[c.status] = status_counts.get(c.status, 0) + 1

    outcomes_rows = db.scalars(
        select(CallOutcome).where(
            CallOutcome.workspace_id == ctx.workspace_id,
            CallOutcome.created_at >= since,
        )
    ).all()
    outcomes: dict[str, int] = {}
    review_required_count = 0
    for out in outcomes_rows:
        outcomes[out.disposition] = outcomes.get(out.disposition, 0) + 1
        if out.review_required:
            review_required_count += 1

    finalized_spend_paise = int(
        db.scalar(
            select(func.coalesce(func.sum(WalletLedger.amount_paise), 0)).where(
                WalletLedger.workspace_id == ctx.workspace_id,
                WalletLedger.type == "settle",
                WalletLedger.created_at >= since,
            )
        )
        or 0
    )

    return {
        "period_days": days,
        "total_calls": total_calls,
        "pstn_calls": pstn_calls,
        "browser_test_sessions": browser_tests,
        "connected_seconds": connected_seconds,
        "connected_minutes": round(connected_seconds / 60, 2),
        "finalized_spend_paise": finalized_spend_paise,
        "status_counts": status_counts,
        "outcomes": outcomes,
        "review_required_count": review_required_count,
        "channel_status": {
            "telephony_provider": settings.cosmivo_telephony_provider,
            "live_pstn_enabled": settings.cosmivo_allow_live_pstn,
            "stt_provider": settings.cosmivo_stt_provider,
            "llm_provider": settings.cosmivo_llm_provider,
            "tts_provider": settings.cosmivo_tts_provider,
        },
    }
