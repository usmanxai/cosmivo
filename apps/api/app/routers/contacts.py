from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import WorkspaceContext, get_workspace_context, require_roles
from app.core.errors import CosmivoError
from app.db.models import Call, Contact, ContactConsent, ImportBatch, SuppressionEntry
from app.db.session import get_db
from app.services.audit import record_audit_log
from app.services.contacts import (
    add_suppression,
    has_valid_consent,
    is_phone_suppressed,
    parse_csv_contacts,
    record_consent_evidence,
    upsert_contact,
)
from app.services.storage import store_private_object
from packages.database import COSMIVO_STORAGE_BUCKETS

router = APIRouter(tags=["Contacts & Suppression"])


class CreateContactRequest(BaseModel):
    phone_e164: str = Field(min_length=7, max_length=32)
    name: str = Field(default="", max_length=200)
    source: str = Field(default="manual", max_length=64)
    fields: dict[str, Any] = Field(default_factory=dict)
    consent_purpose: str | None = None
    consent_evidence_ref: str | None = None


class RecordConsentRequest(BaseModel):
    purpose: str = Field(min_length=2, max_length=128)
    status: str = Field(default="granted")
    evidence_ref: str = Field(min_length=2, max_length=500)


class ImportContactsRequest(BaseModel):
    csv_text: str = Field(min_length=5)
    column_mapping: dict[str, str] = Field(
        default_factory=lambda: {"phone": "phone", "name": "name", "consent_ref": "consent_ref"}
    )
    grant_consent_from_csv: bool = False
    consent_purpose: str = Field(default="outbound_followup", max_length=128)


class CreateSuppressionRequest(BaseModel):
    phone_e164: str = Field(min_length=7, max_length=32)
    scope: str = Field(default="all_outbound")
    reason: str = Field(min_length=2, max_length=300)


def _serialize_contact(db: Session, c: Contact) -> dict[str, Any]:
    return {
        "id": c.id,
        "workspace_id": c.workspace_id,
        "phone_e164": c.phone_e164,
        "name": c.name,
        "source": c.source,
        "fields": c.fields or {},
        "consent_valid": has_valid_consent(db, workspace_id=c.workspace_id, contact_id=c.id),
        "suppressed": is_phone_suppressed(db, workspace_id=c.workspace_id, phone_e164=c.phone_e164),
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
    }


@router.get("/contacts")
def list_contacts(
    q: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    stmt = select(Contact).where(Contact.workspace_id == ctx.workspace_id)
    if q:
        like_q = f"%{q.strip()}%"
        stmt = stmt.where((Contact.name.ilike(like_q)) | (Contact.phone_e164.ilike(like_q)))
    contacts = db.scalars(stmt.order_by(Contact.created_at.desc()).limit(limit)).all()
    items = [_serialize_contact(db, c) for c in contacts]
    return {"items": items, "total": len(items)}


@router.post("/contacts", status_code=201)
def create_contact(
    body: CreateContactRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
) -> dict:
    contact = upsert_contact(
        db,
        workspace_id=ctx.workspace_id,
        phone=body.phone_e164,
        name=body.name,
        source=body.source,
        fields=body.fields,
    )
    if body.consent_purpose and body.consent_evidence_ref:
        record_consent_evidence(
            db,
            workspace_id=ctx.workspace_id,
            actor_id=ctx.actor_id,
            contact_id=contact.id,
            purpose=body.consent_purpose,
            status="granted",
            evidence_ref=body.consent_evidence_ref,
        )
    else:
        db.commit()
    db.refresh(contact)
    return _serialize_contact(db, contact)


@router.get("/contacts/{contact_id}")
def get_contact_detail(
    contact_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    contact = db.scalar(
        select(Contact).where(Contact.id == contact_id, Contact.workspace_id == ctx.workspace_id)
    )
    if not contact:
        raise CosmivoError(404, "CONTACT_NOT_FOUND", "Contact not found")

    consents = db.scalars(
        select(ContactConsent)
        .where(ContactConsent.contact_id == contact.id, ContactConsent.workspace_id == ctx.workspace_id)
        .order_by(ContactConsent.captured_at.desc())
    ).all()
    calls = db.scalars(
        select(Call)
        .where(Call.contact_id == contact.id, Call.workspace_id == ctx.workspace_id)
        .order_by(Call.created_at.desc())
        .limit(20)
    ).all()
    return {
        **_serialize_contact(db, contact),
        "consents": [
            {
                "id": cs.id,
                "purpose": cs.purpose,
                "status": cs.status,
                "evidence_ref": cs.evidence_ref,
                "captured_at": cs.captured_at.isoformat(),
                "revoked_at": cs.revoked_at.isoformat() if cs.revoked_at else None,
            }
            for cs in consents
        ],
        "recent_calls": [
            {
                "id": cl.id,
                "status": cl.status,
                "direction": cl.direction,
                "billable_seconds": cl.billable_seconds,
                "created_at": cl.created_at.isoformat(),
            }
            for cl in calls
        ],
    }


@router.post("/contacts/import", status_code=201)
def import_contacts_csv(
    body: ImportContactsRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    parsed = parse_csv_contacts(csv_text=body.csv_text, column_mapping=body.column_mapping)
    imported = 0
    for row in parsed["valid_rows"]:
        c = upsert_contact(
            db,
            workspace_id=ctx.workspace_id,
            phone=row["phone_e164"],
            name=row["name"],
            source="csv_import",
            fields=row["fields"],
        )
        imported += 1
        if body.grant_consent_from_csv and row.get("consent_ref"):
            db.add(
                ContactConsent(
                    workspace_id=ctx.workspace_id,
                    contact_id=c.id,
                    purpose=body.consent_purpose,
                    status="granted",
                    evidence_ref=row["consent_ref"],
                )
            )

    batch = ImportBatch(
        workspace_id=ctx.workspace_id,
        campaign_id=None,
        created_by=ctx.actor_id,
        total_rows=len(parsed["valid_rows"]) + len(parsed["invalid_rows"]) + parsed["duplicate_rows"],
        valid_rows=len(parsed["valid_rows"]),
        invalid_rows=len(parsed["invalid_rows"]),
        eligible_rows=imported,
        status="completed",
        error_summary=parsed["invalid_rows"][:50],
    )
    db.add(batch)
    db.flush()

    bucket, path = store_private_object(
        settings=settings,
        bucket=COSMIVO_STORAGE_BUCKETS["imports"],
        workspace_id=ctx.workspace_id,
        resource_id=batch.id,
        filename=f"{batch.id}.csv",
        content=body.csv_text.encode("utf-8"),
        content_type="text/csv; charset=utf-8",
    )
    batch.storage_bucket = bucket
    batch.storage_path = path

    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="contacts.csv_import",
        resource_type="import",
        resource_id=batch.id,
        metadata={"imported": imported, "invalid": len(parsed["invalid_rows"])},
    )
    db.commit()
    return {
        "import_id": batch.id,
        "imported_count": imported,
        "duplicate_rows": parsed["duplicate_rows"],
        "invalid_rows": parsed["invalid_rows"],
    }


@router.post("/contacts/{contact_id}/consents", status_code=201)
def add_contact_consent(
    contact_id: str,
    body: RecordConsentRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
) -> dict:
    consent = record_consent_evidence(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        contact_id=contact_id,
        purpose=body.purpose,
        status=body.status,
        evidence_ref=body.evidence_ref,
    )
    return {
        "id": consent.id,
        "contact_id": consent.contact_id,
        "purpose": consent.purpose,
        "status": consent.status,
        "evidence_ref": consent.evidence_ref,
        "captured_at": consent.captured_at.isoformat(),
    }


@router.get("/suppressions")
def list_suppressions(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(
        select(SuppressionEntry)
        .where(SuppressionEntry.workspace_id == ctx.workspace_id)
        .order_by(SuppressionEntry.created_at.desc())
        .limit(limit)
    ).all()
    items = [
        {
            "id": s.id,
            "phone_e164": s.phone_e164,
            "scope": s.scope,
            "reason": s.reason,
            "active": s.active,
            "created_at": s.created_at.isoformat(),
        }
        for s in rows
    ]
    return {"items": items, "total": len(items)}


@router.post("/suppressions", status_code=201)
def create_suppression(
    body: CreateSuppressionRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin", "operator")),
    db: Session = Depends(get_db),
) -> dict:
    suppression, cancelled = add_suppression(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        phone=body.phone_e164,
        reason=body.reason,
        scope=body.scope,
    )
    return {
        "id": suppression.id,
        "phone_e164": suppression.phone_e164,
        "scope": suppression.scope,
        "reason": suppression.reason,
        "active": suppression.active,
        "cancelled_queued_calls": cancelled,
    }


@router.delete("/suppressions/{suppression_id}")
def deactivate_suppression(
    suppression_id: str,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    row = db.scalar(
        select(SuppressionEntry).where(
            SuppressionEntry.id == suppression_id,
            SuppressionEntry.workspace_id == ctx.workspace_id,
        )
    )
    if not row:
        raise CosmivoError(404, "SUPPRESSION_NOT_FOUND", "Suppression record not found")
    row.active = False
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="suppression.deactivate",
        resource_type="suppression_entry",
        resource_id=row.id,
        metadata={},
    )
    db.commit()
    return {"id": row.id, "active": False}
