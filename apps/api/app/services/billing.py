from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.db.models import (
    CreditReservation,
    RateSnapshot,
    UsageRecord,
    Wallet,
    WalletLedger,
)
from app.services.audit import record_audit_log


def calculate_max_reservation_paise(max_duration_seconds: int, rate_paise_per_minute: int) -> int:
    if max_duration_seconds <= 0 or rate_paise_per_minute <= 0:
        return 0
    return (max_duration_seconds * rate_paise_per_minute + 59) // 60


def calculate_call_charge_paise(connected_seconds: int, rate_paise_per_minute: int) -> int:
    """Charge connected seconds pro-rata rounded to nearest paise (PRD Section 17)."""
    if connected_seconds <= 0 or rate_paise_per_minute <= 0:
        return 0
    return (connected_seconds * rate_paise_per_minute * 2 + 60) // 120


def ensure_rate_snapshot(
    db: Session,
    *,
    workspace_id: str,
    rate_paise_per_minute: int,
    created_by: str | None = None,
) -> RateSnapshot:
    existing = db.scalar(
        select(RateSnapshot)
        .where(
            RateSnapshot.workspace_id == workspace_id,
            RateSnapshot.rate_paise_per_minute == rate_paise_per_minute,
        )
        .order_by(RateSnapshot.effective_from.desc())
    )
    if existing:
        return existing
    snap = RateSnapshot(
        workspace_id=workspace_id,
        currency="INR",
        rate_paise_per_minute=rate_paise_per_minute,
        created_by=created_by,
        meta_json={"source": "pilot_rate_card"},
    )
    db.add(snap)
    db.flush()
    return snap


def _get_or_create_wallet_locked(db: Session, workspace_id: str) -> Wallet:
    stmt = select(Wallet).where(Wallet.workspace_id == workspace_id, Wallet.currency == "INR")
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    wallet = db.scalar(stmt)
    if not wallet:
        wallet = Wallet(workspace_id=workspace_id, currency="INR", available_paise=0, reserved_paise=0)
        db.add(wallet)
        db.flush()
    return wallet


def grant_credits(
    db: Session,
    *,
    workspace_id: str,
    actor_id: str,
    amount_paise: int,
    idempotency_key: str,
    reference: str,
    entry_type: str = "credit_grant",
) -> WalletLedger:
    if amount_paise <= 0:
        raise CosmivoError(422, "INVALID_CREDIT_AMOUNT", "Credit grant must be positive integer paise")

    existing = db.scalar(
        select(WalletLedger).where(
            WalletLedger.workspace_id == workspace_id,
            WalletLedger.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing

    wallet = _get_or_create_wallet_locked(db, workspace_id)
    wallet.available_paise += amount_paise
    entry = WalletLedger(
        workspace_id=workspace_id,
        wallet_id=wallet.id,
        call_id=None,
        type=entry_type,
        amount_paise=amount_paise,
        idempotency_key=idempotency_key,
        reference=reference.strip(),
    )
    db.add(entry)
    record_audit_log(
        db,
        workspace_id=workspace_id,
        actor_id=actor_id,
        action=f"wallet.{entry_type}",
        resource_type="wallet",
        resource_id=wallet.id,
        metadata={"amount_paise": amount_paise, "reference": reference.strip()},
    )
    db.commit()
    db.refresh(entry)
    return entry


def reserve_call_funds(
    db: Session,
    *,
    workspace_id: str,
    call_id: str,
    amount_paise: int,
    idempotency_key: str,
) -> WalletLedger:
    existing = db.scalar(
        select(WalletLedger).where(
            WalletLedger.workspace_id == workspace_id,
            WalletLedger.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing

    wallet = _get_or_create_wallet_locked(db, workspace_id)
    if wallet.available_paise < amount_paise:
        raise CosmivoError(
            402,
            "INSUFFICIENT_CREDITS",
            f"Wallet requires at least {amount_paise} paise available to reserve call.",
        )

    wallet.available_paise -= amount_paise
    wallet.reserved_paise += amount_paise
    entry = WalletLedger(
        workspace_id=workspace_id,
        wallet_id=wallet.id,
        call_id=call_id,
        type="reserve",
        amount_paise=amount_paise,
        idempotency_key=idempotency_key,
        reference=f"Reservation for call {call_id}",
    )
    db.add(entry)

    existing_res = db.scalar(
        select(CreditReservation).where(
            CreditReservation.workspace_id == workspace_id,
            CreditReservation.call_id == call_id,
        )
    )
    if not existing_res:
        db.add(
            CreditReservation(
                workspace_id=workspace_id,
                wallet_id=wallet.id,
                call_id=call_id,
                reserved_paise=amount_paise,
                settled_paise=0,
                released_paise=0,
                status="reserved",
            )
        )

    db.flush()
    return entry


def settle_call_funds(
    db: Session,
    *,
    workspace_id: str,
    call_id: str,
    reserved_paise: int,
    actual_charge_paise: int,
    idempotency_key: str,
    billable_seconds: int = 0,
    rate_paise_per_minute: int = 500,
    rate_snapshot_id: str | None = None,
) -> tuple[WalletLedger, int]:
    """Settle actual usage once per call and release unused reservation atomically (FR-31, FR-32)."""
    existing = db.scalar(
        select(WalletLedger).where(
            WalletLedger.workspace_id == workspace_id,
            WalletLedger.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing, 0

    wallet = _get_or_create_wallet_locked(db, workspace_id)
    effective_reserved = min(reserved_paise, wallet.reserved_paise)
    charge = min(max(0, actual_charge_paise), effective_reserved)
    release_amount = max(0, effective_reserved - charge)

    wallet.reserved_paise -= effective_reserved
    wallet.available_paise += release_amount

    settle_entry = WalletLedger(
        workspace_id=workspace_id,
        wallet_id=wallet.id,
        call_id=call_id,
        type="settle",
        amount_paise=charge,
        idempotency_key=idempotency_key,
        reference=f"Settlement for call {call_id}",
    )
    db.add(settle_entry)

    if release_amount > 0:
        release_key = f"{idempotency_key}:release"
        existing_rel = db.scalar(
            select(WalletLedger).where(
                WalletLedger.workspace_id == workspace_id,
                WalletLedger.idempotency_key == release_key,
            )
        )
        if not existing_rel:
            db.add(
                WalletLedger(
                    workspace_id=workspace_id,
                    wallet_id=wallet.id,
                    call_id=call_id,
                    type="release",
                    amount_paise=release_amount,
                    idempotency_key=release_key,
                    reference=f"Released unused reservation for call {call_id}",
                )
            )

    reservation = db.scalar(
        select(CreditReservation).where(
            CreditReservation.workspace_id == workspace_id,
            CreditReservation.call_id == call_id,
        )
    )
    if reservation:
        reservation.settled_paise = charge
        reservation.released_paise = release_amount
        reservation.status = "settled" if charge > 0 else "released"

    existing_usage = db.scalar(
        select(UsageRecord).where(
            UsageRecord.workspace_id == workspace_id,
            UsageRecord.call_id == call_id,
        )
    )
    if not existing_usage:
        db.add(
            UsageRecord(
                workspace_id=workspace_id,
                call_id=call_id,
                wallet_id=wallet.id,
                rate_snapshot_id=rate_snapshot_id,
                billable_seconds=max(0, billable_seconds),
                rate_paise_per_minute=max(0, rate_paise_per_minute),
                amount_paise=charge,
                currency="INR",
                settled_at=datetime.now(UTC),
            )
        )

    db.flush()
    return settle_entry, release_amount
