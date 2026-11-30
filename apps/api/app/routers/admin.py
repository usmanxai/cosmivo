from __future__ import annotations

from uuid import uuid4

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import AuthContext, require_platform_admin
from app.core.errors import CosmivoError
from app.db.models import AuditLog, Job, Tenant, Wallet
from app.db.session import get_db
from app.services.audit import record_audit_log
from app.services.billing import grant_credits

router = APIRouter(prefix="/admin", tags=["Platform Admin"])


class WalletAdjustmentRequest(BaseModel):
    amount_paise: int = Field(gt=0, le=10_000_000)
    reference: str = Field(min_length=3, max_length=240)
    idempotency_key: str | None = None


class SuspendTenantRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.get("/tenants")
def admin_list_tenants(
    _: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    tenants = db.scalars(select(Tenant).order_by(Tenant.created_at.desc())).all()
    wallets = {w.tenant_id: w for w in db.scalars(select(Wallet)).all()}
    items = [
        {
            "id": t.id,
            "name": t.name,
            "status": t.status,
            "timezone": t.timezone,
            "settings": t.settings or {},
            "available_paise": wallets[t.id].available_paise if t.id in wallets else 0,
            "reserved_paise": wallets[t.id].reserved_paise if t.id in wallets else 0,
            "created_at": t.created_at.isoformat(),
        }
        for t in tenants
    ]
    return {"items": items, "total": len(items)}


@router.post("/tenants/{tenant_id}/suspend")
def suspend_tenant(
    tenant_id: str,
    body: SuspendTenantRequest,
    admin: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Tenant not found")
    tenant.status = "suspended"
    record_audit_log(
        db,
        tenant_id=tenant.id,
        actor_id=admin.user_id,
        action="admin.tenant_suspend",
        resource_type="tenant",
        resource_id=tenant.id,
        metadata={"reason": body.reason},
    )
    db.commit()
    return {"id": tenant.id, "status": tenant.status}


@router.post("/tenants/{tenant_id}/unsuspend")
def unsuspend_tenant(
    tenant_id: str,
    admin: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Tenant not found")
    tenant.status = "active"
    record_audit_log(
        db,
        tenant_id=tenant.id,
        actor_id=admin.user_id,
        action="admin.tenant_unsuspend",
        resource_type="tenant",
        resource_id=tenant.id,
        metadata={},
    )
    db.commit()
    return {"id": tenant.id, "status": tenant.status}


@router.post("/tenants/{tenant_id}/wallet-adjustments", status_code=201)
def manual_credit_grant(
    tenant_id: str,
    body: WalletAdjustmentRequest,
    admin: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    """FR-30: Manual verified credit grant creating immutable ledger entry & audit log."""
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Tenant not found")

    idem = (body.idempotency_key or "").strip() or f"admin_grant:{uuid4().hex}"
    entry = grant_credits(
        db,
        tenant_id=tenant.id,
        actor_id=admin.user_id,
        amount_paise=body.amount_paise,
        idempotency_key=idem,
        reference=body.reference,
        entry_type="credit_grant",
    )
    wallet = db.get(Wallet, entry.wallet_id)
    return {
        "ledger_entry_id": entry.id,
        "tenant_id": tenant.id,
        "amount_paise": entry.amount_paise,
        "available_paise": wallet.available_paise if wallet else 0,
        "reference": entry.reference,
    }


@router.get("/provider-health")
def provider_health(
    _: AuthContext = Depends(require_platform_admin),
    settings: Settings = Depends(get_settings),
) -> dict:
    return {
        "stt": {
            "configured": settings.cosmivo_stt_provider,
            "has_credentials": bool(settings.sarvam_api_key or settings.deepgram_api_key),
        },
        "llm": {
            "configured": settings.cosmivo_llm_provider,
            "has_credentials": bool(settings.gemini_api_key or settings.openai_api_key),
        },
        "tts": {
            "configured": settings.cosmivo_tts_provider,
            "has_credentials": bool(settings.sarvam_api_key),
        },
        "telephony": {
            "configured": settings.cosmivo_telephony_provider,
            "allow_live_pstn": settings.cosmivo_allow_live_pstn,
            "has_credentials": bool(settings.exotel_account_sid and settings.exotel_api_key),
        },
    }


@router.get("/jobs")
def admin_list_jobs(
    limit: int = Query(default=40, ge=1, le=100),
    _: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(select(Job).order_by(Job.created_at.desc()).limit(limit)).all()
    return {
        "items": [
            {
                "id": j.id,
                "tenant_id": j.tenant_id,
                "kind": j.kind,
                "status": j.status,
                "attempts": j.attempts,
                "last_error": j.last_error,
                "created_at": j.created_at.isoformat(),
            }
            for j in rows
        ],
        "total": len(rows),
    }


@router.get("/audit-logs")
def admin_audit_logs(
    limit: int = Query(default=50, ge=1, le=100),
    _: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)).all()
    return {
        "items": [
            {
                "id": a.id,
                "tenant_id": a.tenant_id,
                "actor_id": a.actor_id,
                "action": a.action,
                "resource_type": a.resource_type,
                "resource_id": a.resource_id,
                "metadata": a.meta_json,
                "created_at": a.created_at.isoformat(),
            }
            for a in rows
        ],
        "total": len(rows),
    }
