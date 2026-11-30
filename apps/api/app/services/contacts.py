from __future__ import annotations

import csv
import io
import re
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.db.models import CampaignContact, Consent, Contact, Job, Suppression
from app.services.audit import record_audit_log

_E164_RE = re.compile(r"^\+[1-9]\d{7,14}$")
_INDIA_LOCAL_RE = re.compile(r"^[6-9]\d{9}$")
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: str) -> str:
    stripped = value.strip()
    if stripped and stripped[0] in _FORMULA_PREFIXES and not _E164_RE.match(stripped):
        return f"'{stripped}"
    return stripped


def normalize_e164(raw_phone: str) -> str:
    cleaned = re.sub(r"[\s\-().]", "", raw_phone.strip())
    if not cleaned:
        raise CosmivoError(
            422,
            "INVALID_PHONE_E164",
            "Phone number cannot be empty",
            [{"field": "phone_e164", "message": "Provide valid E.164 phone number"}],
        )
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    elif cleaned.startswith("0") and len(cleaned) == 11 and _INDIA_LOCAL_RE.match(cleaned[1:]):
        cleaned = "+91" + cleaned[1:]
    elif not cleaned.startswith("+"):
        if _INDIA_LOCAL_RE.match(cleaned):
            cleaned = "+91" + cleaned
        elif cleaned.startswith("91") and len(cleaned) == 12 and _INDIA_LOCAL_RE.match(cleaned[2:]):
            cleaned = "+" + cleaned
        else:
            cleaned = "+" + cleaned

    if not _E164_RE.match(cleaned):
        raise CosmivoError(
            422,
            "INVALID_PHONE_E164",
            f"Phone number '{raw_phone}' is not valid E.164 format",
            [{"field": "phone_e164", "message": "Must conform to E.164 (e.g. +919876543210)"}],
        )
    return cleaned


def upsert_contact(
    db: Session,
    *,
    tenant_id: str,
    phone: str,
    name: str = "",
    source: str = "manual",
    fields: dict[str, Any] | None = None,
) -> Contact:
    phone_e164 = normalize_e164(phone)
    contact = db.scalar(
        select(Contact).where(Contact.tenant_id == tenant_id, Contact.phone_e164 == phone_e164)
    )
    if contact:
        if name.strip():
            contact.name = name.strip()
        if fields:
            contact.fields = {**(contact.fields or {}), **fields}
        db.flush()
        return contact

    contact = Contact(
        tenant_id=tenant_id,
        phone_e164=phone_e164,
        name=name.strip(),
        source=source.strip() or "manual",
        fields=fields or {},
    )
    db.add(contact)
    db.flush()
    return contact


def record_consent_evidence(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    contact_id: str,
    purpose: str,
    status: str,
    evidence_ref: str,
) -> Consent:
    contact = db.scalar(select(Contact).where(Contact.id == contact_id, Contact.tenant_id == tenant_id))
    if not contact:
        raise CosmivoError(404, "CONTACT_NOT_FOUND", "Contact not found in workspace")
    if status not in {"granted", "revoked", "pending"}:
        raise CosmivoError(422, "INVALID_CONSENT_STATUS", "Consent status must be granted, revoked, or pending")

    consent = Consent(
        tenant_id=tenant_id,
        contact_id=contact.id,
        purpose=purpose.strip(),
        status=status,
        evidence_ref=evidence_ref.strip(),
        captured_at=datetime.now(UTC),
        revoked_at=datetime.now(UTC) if status == "revoked" else None,
    )
    db.add(consent)
    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="consent.record",
        resource_type="consent",
        resource_id=contact.id,
        metadata={"purpose": purpose, "status": status},
    )
    db.commit()
    db.refresh(consent)
    return consent


def has_valid_consent(db: Session, *, tenant_id: str, contact_id: str) -> bool:
    latest = db.scalar(
        select(Consent)
        .where(Consent.tenant_id == tenant_id, Consent.contact_id == contact_id)
        .order_by(Consent.captured_at.desc(), Consent.created_at.desc())
    )
    return bool(latest and latest.status == "granted" and latest.revoked_at is None)


def is_phone_suppressed(db: Session, *, tenant_id: str, phone_e164: str) -> bool:
    row = db.scalar(
        select(Suppression).where(
            Suppression.tenant_id == tenant_id,
            Suppression.phone_e164 == phone_e164,
            Suppression.active.is_(True),
        )
    )
    return row is not None


def add_suppression(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    phone: str,
    reason: str,
    scope: str = "all_outbound",
) -> tuple[Suppression, int]:
    """FR-17: Centrally suppress number and immediately block future queued campaign/job calls."""
    phone_e164 = normalize_e164(phone)
    suppression = db.scalar(
        select(Suppression).where(
            Suppression.tenant_id == tenant_id,
            Suppression.phone_e164 == phone_e164,
            Suppression.scope == scope,
        )
    )
    if suppression:
        suppression.active = True
        suppression.reason = reason.strip()
    else:
        suppression = Suppression(
            tenant_id=tenant_id,
            phone_e164=phone_e164,
            scope=scope,
            reason=reason.strip(),
            active=True,
        )
        db.add(suppression)
    db.flush()

    # Revoke active consents for this contact and cancel queued campaign contacts/jobs
    cancelled_count = 0
    contact = db.scalar(
        select(Contact).where(Contact.tenant_id == tenant_id, Contact.phone_e164 == phone_e164)
    )
    if contact:
        active_consents = db.scalars(
            select(Consent).where(
                Consent.tenant_id == tenant_id,
                Consent.contact_id == contact.id,
                Consent.status == "granted",
            )
        ).all()
        for c in active_consents:
            c.status = "revoked"
            c.revoked_at = datetime.now(UTC)

        queued_cc = db.scalars(
            select(CampaignContact).where(
                CampaignContact.tenant_id == tenant_id,
                CampaignContact.contact_id == contact.id,
                CampaignContact.state.in_(["pending", "queued", "retry_scheduled"]),
            )
        ).all()
        for cc in queued_cc:
            cc.state = "suppressed"
            cc.last_error = "Suppressed via opt-out"
            cancelled_count += 1

        queued_jobs = db.scalars(
            select(Job).where(Job.tenant_id == tenant_id, Job.status == "queued")
        ).all()
        for job in queued_jobs:
            jpayload = job.payload or {}
            if jpayload.get("contact_id") == contact.id or jpayload.get("phone_e164") == phone_e164:
                job.status = "canceled"
                job.last_error = "Suppressed via opt-out"

    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="suppression.activate",
        resource_type="suppression",
        resource_id=suppression.id,
        metadata={"scope": scope, "reason": reason.strip(), "cancelled_queued": cancelled_count},
    )
    db.commit()
    db.refresh(suppression)
    return suppression, cancelled_count


def parse_csv_contacts(
    *,
    csv_text: str,
    column_mapping: dict[str, str],
    max_rows: int = 10000,
) -> dict[str, Any]:
    """Validate CSV rows with column mapping and duplicate detection (FR-13)."""
    if len(csv_text.encode("utf-8")) > 5 * 1024 * 1024:
        raise CosmivoError(413, "CSV_TOO_LARGE", "CSV payload exceeds 5 MB pilot limit")

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    if not reader.fieldnames:
        raise CosmivoError(422, "INVALID_CSV", "CSV header row is missing")

    phone_col = column_mapping.get("phone", "phone")
    name_col = column_mapping.get("name", "name")
    consent_col = column_mapping.get("consent_ref", "consent_ref")

    valid_rows: list[dict[str, Any]] = []
    invalid_rows: list[dict[str, Any]] = []
    seen_phones: set[str] = set()
    duplicate_rows = 0

    for idx, row in enumerate(reader, start=2):
        if idx - 1 > max_rows:
            raise CosmivoError(422, "CSV_ROW_LIMIT_EXCEEDED", f"CSV exceeds {max_rows} row limit")
        raw_phone = str(row.get(phone_col, "") or "")
        try:
            normalized = normalize_e164(raw_phone)
        except CosmivoError:
            invalid_rows.append({"row": idx, "raw_phone": raw_phone, "error": "Invalid E.164 phone"})
            continue

        if normalized in seen_phones:
            duplicate_rows += 1
            continue
        seen_phones.add(normalized)

        raw_name = str(row.get(name_col, "") or "")
        consent_ref = str(row.get(consent_col, "") or "").strip()
        extra_fields = {
            k: sanitize_csv_cell(str(v or ""))
            for k, v in row.items()
            if k not in {phone_col, name_col, consent_col} and k is not None
        }
        valid_rows.append(
            {
                "phone_e164": normalized,
                "name": sanitize_csv_cell(raw_name),
                "consent_ref": consent_ref,
                "fields": extra_fields,
            }
        )

    return {
        "valid_rows": valid_rows,
        "invalid_rows": invalid_rows,
        "duplicate_rows": duplicate_rows,
    }
