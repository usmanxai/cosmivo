from __future__ import annotations

import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.core.security import validate_public_https_url
from app.db.models import Integration, OutboxEvent, WebhookDelivery

_RETRY_SCHEDULE_MINUTES = (1, 5, 30, 120, 1440)


def sign_outgoing_webhook(*, raw_body: bytes, secret: str, timestamp: int) -> str:
    payload = f"{timestamp}.".encode() + raw_body
    digest = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


async def process_pending_outbox_events(
    db: Session,
    *,
    limit: int = 20,
    transport: httpx.AsyncBaseTransport | None = None,
) -> int:
    """Enqueue & dispatch outgoing webhooks for pending transactional outbox events."""
    now = datetime.now(UTC)
    events = db.scalars(
        select(OutboxEvent)
        .where(OutboxEvent.status == "pending", OutboxEvent.available_at <= now)
        .order_by(OutboxEvent.created_at.asc())
        .limit(limit)
    ).all()

    dispatched = 0
    for ev in events:
        integrations = db.scalars(
            select(Integration).where(
                Integration.workspace_id == ev.workspace_id,
                Integration.kind == "webhook",
                Integration.status == "active",
            )
        ).all()
        matching = [
            integ
            for integ in integrations
            if ev.topic in list((integ.config or {}).get("events") or [ev.topic])
        ]
        if not matching:
            ev.status = "dispatched"
            ev.dispatched_at = now
            dispatched += 1
            continue

        all_ok = True
        raw_body = json.dumps(
            {
                "event_id": ev.id,
                "topic": ev.topic,
                "workspace_id": ev.workspace_id,
                "data": ev.payload,
                "occurred_at": ev.created_at.isoformat(),
                "schema_version": "2026-11-01",
            },
            separators=(",", ":"),
        ).encode("utf-8")

        for integ in matching:
            delivery = WebhookDelivery(
                workspace_id=ev.workspace_id,
                event_id=ev.id,
                outbox_event_id=ev.id,
                integration_id=integ.id,
                attempt=1,
                status="pending",
            )
            db.add(delivery)
            db.flush()

            target_url = str((integ.config or {}).get("url") or "")
            try:
                validate_public_https_url(target_url, resolve_dns=(transport is None))
                ts = int(time.time())
                sig = sign_outgoing_webhook(raw_body=raw_body, secret=integ.secret_ref or "webhook", timestamp=ts)
                async with httpx.AsyncClient(timeout=5.0, transport=transport) as client:
                    res = await client.post(
                        target_url,
                        content=raw_body,
                        headers={
                            "Content-Type": "application/json",
                            "X-Cosmivo-Event-Id": ev.id,
                            "X-Cosmivo-Timestamp": str(ts),
                            "X-Cosmivo-Signature": sig,
                        },
                    )
                delivery.response_status = res.status_code
                if 200 <= res.status_code < 300:
                    delivery.status = "delivered"
                else:
                    all_ok = False
                    delivery.status = "retrying"
                    delivery.next_attempt_at = now + timedelta(minutes=_RETRY_SCHEDULE_MINUTES[0])
                    delivery.last_error = f"HTTP_{res.status_code}"
            except CosmivoError as exc:
                all_ok = False
                delivery.status = "dead_letter"
                delivery.last_error = exc.code
            except Exception as exc:
                all_ok = False
                delivery.status = "retrying"
                delivery.next_attempt_at = now + timedelta(minutes=_RETRY_SCHEDULE_MINUTES[0])
                delivery.last_error = type(exc).__name__

        ev.status = "dispatched" if all_ok else "failed"
        ev.dispatched_at = now if all_ok else None
        dispatched += 1

    db.commit()
    return dispatched
