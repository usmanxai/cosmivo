from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.core.security import sha256_hex
from app.db.models import IdempotencyRecord


def compute_request_hash(payload: Any) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return sha256_hex(canonical)


def check_idempotency(
    db: Session,
    *,
    workspace_id: str,
    route: str,
    key: str,
    request_payload: Any,
) -> tuple[IdempotencyRecord | None, str]:
    request_hash = compute_request_hash(request_payload)
    existing = db.scalar(
        select(IdempotencyRecord).where(
            IdempotencyRecord.workspace_id == workspace_id,
            IdempotencyRecord.route == route,
            IdempotencyRecord.key == key,
        )
    )
    if existing:
        if existing.request_hash != request_hash:
            raise CosmivoError(
                409,
                "IDEMPOTENCY_CONFLICT",
                "Idempotency-Key was already used with a different request payload",
            )
        return existing, request_hash
    return None, request_hash


def save_idempotency_record(
    db: Session,
    *,
    workspace_id: str,
    route: str,
    key: str,
    request_hash: str,
    status_code: int,
    response: dict[str, Any],
    ttl_hours: int = 48,
) -> IdempotencyRecord:
    rec = IdempotencyRecord(
        workspace_id=workspace_id,
        key=key,
        route=route,
        request_hash=request_hash,
        status_code=status_code,
        response=response,
        expires_at=datetime.now(UTC) + timedelta(hours=ttl_hours),
    )
    db.add(rec)
    db.flush()
    return rec
