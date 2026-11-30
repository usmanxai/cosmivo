from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.db.models import LedgerEntry, Wallet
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


def _get_or_create_wallet_locked(db: Session, tenant_id: str) -> Wallet:
    stmt = select(Wallet).where(Wallet.tenant_id == tenant_id, Wallet.currency == "INR")
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    wallet = db.scalar(stmt)
    if not wallet:
        wallet = Wallet(tenant_id=tenant_id, currency="INR", available_paise=0, reserved_paise=0)
        db.add(wallet)
        db.flush()
    return wallet


def grant_credits(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    amount_paise: int,
    idempotency_key: str,
    reference: str,
    entry_type: str = "credit_grant",
) -> LedgerEntry:
    if amount_paise <= 0:
        raise CosmivoError(422, "INVALID_CREDIT_AMOUNT", "Credit grant must be positive integer paise")

    existing = db.scalar(
        select(LedgerEntry).where(
            LedgerEntry.tenant_id == tenant_id,
            LedgerEntry.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing

    wallet = _get_or_create_wallet_locked(db, tenant_id)
    wallet.available_paise += amount_paise
    entry = LedgerEntry(
        tenant_id=tenant_id,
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
        tenant_id=tenant_id,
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
    tenant_id: str,
    call_id: str,
    amount_paise: int,
    idempotency_key: str,
) -> LedgerEntry:
    existing = db.scalar(
        select(LedgerEntry).where(
            LedgerEntry.tenant_id == tenant_id,
            LedgerEntry.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing

    wallet = _get_or_create_wallet_locked(db, tenant_id)
    if wallet.available_paise < amount_paise:
        raise CosmivoError(
            402,
            "INSUFFICIENT_CREDITS",
            f"Wallet requires at least {amount_paise} paise available to reserve call.",
        )

    wallet.available_paise -= amount_paise
    wallet.reserved_paise += amount_paise
    entry = LedgerEntry(
        tenant_id=tenant_id,
        wallet_id=wallet.id,
        call_id=call_id,
        type="reserve",
        amount_paise=amount_paise,
        idempotency_key=idempotency_key,
        reference=f"Reservation for call {call_id}",
    )
    db.add(entry)
    db.flush()
    return entry


def settle_call_funds(
    db: Session,
    *,
    tenant_id: str,
    call_id: str,
    reserved_paise: int,
    actual_charge_paise: int,
    idempotency_key: str,
) -> tuple[LedgerEntry, int]:
    """Settle actual usage once per call and release unused reservation atomically (FR-31, FR-32)."""
    existing = db.scalar(
        select(LedgerEntry).where(
            LedgerEntry.tenant_id == tenant_id,
            LedgerEntry.idempotency_key == idempotency_key,
        )
    )
    if existing:
        return existing, 0

    wallet = _get_or_create_wallet_locked(db, tenant_id)
    effective_reserved = min(reserved_paise, wallet.reserved_paise)
    charge = min(max(0, actual_charge_paise), effective_reserved)
    release_amount = max(0, effective_reserved - charge)

    wallet.reserved_paise -= effective_reserved
    wallet.available_paise += release_amount

    settle_entry = LedgerEntry(
        tenant_id=tenant_id,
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
            select(LedgerEntry).where(
                LedgerEntry.tenant_id == tenant_id,
                LedgerEntry.idempotency_key == release_key,
            )
        )
        if not existing_rel:
            db.add(
                LedgerEntry(
                    tenant_id=tenant_id,
                    wallet_id=wallet.id,
                    call_id=call_id,
                    type="release",
                    amount_paise=release_amount,
                    idempotency_key=release_key,
                    reference=f"Released unused reservation for call {call_id}",
                )
            )

    db.flush()
    return settle_entry, release_amount
