from __future__ import annotations

import secrets
from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import WorkspaceContext, get_workspace_context, require_roles
from app.core.errors import CosmivoError
from app.core.security import generate_api_key, validate_public_https_url
from app.db.models import ApiKey, Integration
from app.db.session import get_db
from app.services.audit import record_audit_log

router = APIRouter(prefix="/settings", tags=["Workspace Settings"])


class CreateApiKeyRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    scopes: list[str] = Field(default_factory=lambda: ["leads:write"])


class CreateWebhookIntegrationRequest(BaseModel):
    url: str = Field(min_length=10, max_length=500)
    events: list[str] = Field(default_factory=lambda: ["call.completed", "call.failed"])


@router.get("/api-keys")
def list_api_keys(
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    keys = db.scalars(
        select(ApiKey)
        .where(ApiKey.workspace_id == ctx.workspace_id)
        .order_by(ApiKey.created_at.desc())
    ).all()
    items = [
        {
            "id": k.id,
            "name": k.name,
            "prefix": k.prefix,
            "scopes": k.scopes,
            "revoked_at": k.revoked_at.isoformat() if k.revoked_at else None,
            "created_at": k.created_at.isoformat(),
        }
        for k in keys
    ]
    return {"items": items, "total": len(items)}


@router.post("/api-keys", status_code=201)
def create_api_key(
    body: CreateApiKeyRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    """Create scoped integration API key; plaintext displayed ONCE."""
    plaintext, prefix, key_hash = generate_api_key()
    key = ApiKey(
        workspace_id=ctx.workspace_id,
        name=body.name.strip(),
        key_hash=key_hash,
        prefix=prefix,
        scopes=body.scopes,
    )
    db.add(key)
    db.flush()
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="api_key.create",
        resource_type="api_key",
        resource_id=key.id,
        metadata={"prefix": prefix, "scopes": body.scopes},
    )
    db.commit()
    db.refresh(key)
    return {
        "id": key.id,
        "name": key.name,
        "prefix": key.prefix,
        "scopes": key.scopes,
        "secret": plaintext,
        "created_at": key.created_at.isoformat(),
    }


@router.delete("/api-keys/{key_id}")
def revoke_api_key(
    key_id: str,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    key = db.scalar(
        select(ApiKey).where(ApiKey.id == key_id, ApiKey.workspace_id == ctx.workspace_id)
    )
    if not key:
        raise CosmivoError(404, "API_KEY_NOT_FOUND", "API key not found")
    key.revoked_at = datetime.now(UTC)
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="api_key.revoke",
        resource_type="api_key",
        resource_id=key.id,
        metadata={"prefix": key.prefix},
    )
    db.commit()
    return {"id": key.id, "revoked": True}


@router.get("/integrations")
def list_integrations(
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.scalars(
        select(Integration)
        .where(Integration.workspace_id == ctx.workspace_id)
        .order_by(Integration.created_at.desc())
    ).all()
    items = [
        {
            "id": row.id,
            "kind": row.kind,
            "status": row.status,
            "config": row.config,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return {"items": items, "total": len(items)}


@router.post("/integrations/webhooks", status_code=201)
def create_webhook_integration(
    body: CreateWebhookIntegrationRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    safe_url = validate_public_https_url(body.url.strip(), resolve_dns=True)
    signing_secret = f"whsec_{secrets.token_urlsafe(24)}"
    row = Integration(
        workspace_id=ctx.workspace_id,
        kind="webhook",
        secret_ref=signing_secret,
        config={"url": safe_url, "events": body.events},
        status="active",
    )
    db.add(row)
    db.flush()
    record_audit_log(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        action="integration.webhook_create",
        resource_type="integration",
        resource_id=row.id,
        metadata={"url": safe_url, "events": body.events},
    )
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "kind": row.kind,
        "status": row.status,
        "url": safe_url,
        "events": body.events,
        "signing_secret": signing_secret,
        "created_at": row.created_at.isoformat(),
    }


@router.get("/overview")
def settings_overview(
    ctx: WorkspaceContext = Depends(get_workspace_context),
) -> dict:
    return {
        "workspace_id": ctx.workspace_id,
        "workspace_name": ctx.workspace_name,
        "role": ctx.role,
        "compliance": ctx.workspace_settings,
    }
