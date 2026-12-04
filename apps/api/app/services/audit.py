from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.logging import sanitize_log_payload
from app.db.models import AuditLog


def record_audit_log(
    db: Session,
    *,
    workspace_id: str,
    actor_id: str | None,
    action: str,
    resource_type: str,
    resource_id: str,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        workspace_id=workspace_id,
        actor_id=actor_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        meta_json=sanitize_log_payload(metadata or {}),
    )
    db.add(entry)
    return entry
