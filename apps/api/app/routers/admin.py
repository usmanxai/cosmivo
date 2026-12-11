from __future__ import annotations

from uuid import uuid4

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import AuthContext, require_platform_admin
from app.core.errors import CosmivoError
from app.db.models import AuditLog, DemoRequest, Job, Wallet, Workspace
from app.db.session import get_db
from app.services.audit import record_audit_log
from app.services.billing import grant_credits

router = APIRouter(prefix="/admin", tags=["Platform Admin"])


class WalletAdjustmentRequest(BaseModel):
    amount_paise: int = Field(gt=0, le=10_000_000)
    reference: str = Field(min_length=3, max_length=240)
    idempotency_key: str | None = None


class SuspendWorkspaceRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.get("/workspaces")
@router.get("/tenants")
def admin_list_workspaces(
    _: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    workspaces = db.scalars(select(Workspace).order_by(Workspace.created_at.desc())).all()
    wallets = {w.workspace_id: w for w in db.scalars(select(Wallet)).all()}
    items = [
        {
            "id": ws.id,
            "name": ws.name,
            "status": ws.status,
            "timezone": ws.timezone,
            "settings": ws.settings or {},
            "available_paise": wallets[ws.id].available_paise if ws.id in wallets else 0,
            "reserved_paise": wallets[ws.id].reserved_paise if ws.id in wallets else 0,
            "created_at": ws.created_at.isoformat(),
        }
        for ws in workspaces
    ]
    return {"items": items, "total": len(items)}


@router.post("/workspaces/{workspace_id}/suspend")
@router.post("/tenants/{workspace_id}/suspend")
def suspend_workspace(
    workspace_id: str,
    body: SuspendWorkspaceRequest,
    admin: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    workspace = db.get(Workspace, workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")
    workspace.status = "suspended"
    record_audit_log(
        db,
        workspace_id=workspace.id,
        actor_id=admin.user_id,
        action="admin.workspace_suspend",
        resource_type="workspace",
        resource_id=workspace.id,
        metadata={"reason": body.reason},
    )
    db.commit()
    return {"id": workspace.id, "status": workspace.status}


@router.post("/workspaces/{workspace_id}/unsuspend")
@router.post("/tenants/{workspace_id}/unsuspend")
def unsuspend_workspace(
    workspace_id: str,
    admin: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    workspace = db.get(Workspace, workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")
    workspace.status = "active"
    record_audit_log(
        db,
        workspace_id=workspace.id,
        actor_id=admin.user_id,
        action="admin.workspace_unsuspend",
        resource_type="workspace",
        resource_id=workspace.id,
        metadata={},
    )
    db.commit()
    return {"id": workspace.id, "status": workspace.status}


@router.post("/workspaces/{workspace_id}/wallet-adjustments", status_code=201)
@router.post("/tenants/{workspace_id}/wallet-adjustments", status_code=201)
def manual_credit_grant(
    workspace_id: str,
    body: WalletAdjustmentRequest,
    admin: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    """FR-30: Manual verified credit grant creating immutable ledger entry & audit log."""
    workspace = db.get(Workspace, workspace_id)
    if not workspace:
        raise CosmivoError(404, "WORKSPACE_NOT_FOUND", "Workspace not found")

    idem = (body.idempotency_key or "").strip() or f"admin_grant:{uuid4().hex}"
    entry = grant_credits(
        db,
        workspace_id=workspace.id,
        actor_id=admin.user_id,
        amount_paise=body.amount_paise,
        idempotency_key=idem,
        reference=body.reference,
        entry_type="credit_grant",
    )
    wallet = db.get(Wallet, entry.wallet_id)
    return {
        "ledger_entry_id": entry.id,
        "workspace_id": workspace.id,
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
        "auth": {
            "mode": settings.cosmivo_auth_mode,
            "supabase_configured": bool(settings.supabase_url and settings.supabase_anon_key),
        },
        "storage": {
            "mode": settings.effective_storage_mode,
        },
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
                "workspace_id": j.workspace_id,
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
                "workspace_id": a.workspace_id,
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


@router.get("/demo-requests")
def admin_list_demo_requests(
    limit: int = Query(default=50, ge=1, le=200),
    _: AuthContext = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(select(DemoRequest).order_by(DemoRequest.created_at.desc()).limit(limit)).all()
    return {
        "items": [
            {
                "id": d.id,
                "request_id": d.request_id,
                "full_name": d.full_name,
                "work_email": d.work_email,
                "company": d.company,
                "phone": d.phone,
                "preferred_language": d.preferred_language,
                "use_case": d.use_case,
                "status": d.status,
                "source": d.source,
                "created_at": d.created_at.isoformat(),
            }
            for d in rows
        ],
        "total": len(rows),
    }
