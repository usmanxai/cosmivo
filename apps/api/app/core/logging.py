from __future__ import annotations

import json
import logging
import re
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")
tenant_id_ctx: ContextVar[str] = ContextVar("tenant_id", default="-")
call_id_ctx: ContextVar[str] = ContextVar("call_id", default="-")
campaign_id_ctx: ContextVar[str] = ContextVar("campaign_id", default="-")
agent_version_id_ctx: ContextVar[str] = ContextVar("agent_version_id", default="-")

_PHONE_PATTERN = re.compile(r"(\+?\d[\d\-\s]{6,}\d)")
_EMAIL_PATTERN = re.compile(r"([A-Za-z0-9._%+\-]+)@([A-Za-z0-9.\-]+\.[A-Za-z]{2,})")
_SECRET_PATTERN = re.compile(
    r"(csmv_(?:live|test)_[A-Za-z0-9_\-]+|sb_secret_[A-Za-z0-9_\-]+|Bearer\s+[A-Za-z0-9\-._~+/]+=*|AIza[0-9A-Za-z\-_]{20,}|sk-[A-Za-z0-9]{16,})"
)
_SENSITIVE_KEYS = {
    "password",
    "password_hash",
    "secret",
    "token",
    "api_key",
    "authorization",
    "transcript",
    "transcript_text",
    "raw_transcript",
    "phone",
    "phone_e164",
}


def redact_text(value: str) -> str:
    """Mask phone numbers, emails, and credentials in operational logs."""
    masked = _SECRET_PATTERN.sub("[REDACTED_SECRET]", value)
    masked = _EMAIL_PATTERN.sub(r"[REDACTED_EMAIL]@\2", masked)

    def _mask_phone(match: re.Match[str]) -> str:
        digits = re.sub(r"\D", "", match.group(1))
        if len(digits) < 7:
            return match.group(0)
        return f"[REDACTED_PHONE_***{digits[-4:]}]"

    return _PHONE_PATTERN.sub(_mask_phone, masked)


def sanitize_log_payload(obj: Any) -> Any:
    if isinstance(obj, dict):
        sanitized: dict[str, Any] = {}
        for k, v in obj.items():
            if str(k).lower() in _SENSITIVE_KEYS:
                sanitized[str(k)] = "[REDACTED]"
            else:
                sanitized[str(k)] = sanitize_log_payload(v)
        return sanitized
    if isinstance(obj, list):
        return [sanitize_log_payload(item) for item in obj]
    if isinstance(obj, str):
        return redact_text(obj)
    return obj


class JsonRedactingFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        base: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_text(record.getMessage()),
            "request_id": request_id_ctx.get("-"),
            "tenant_id": tenant_id_ctx.get("-"),
            "call_id": call_id_ctx.get("-"),
            "campaign_id": campaign_id_ctx.get("-"),
            "agent_version_id": agent_version_id_ctx.get("-"),
        }
        extra = getattr(record, "extra_data", None)
        if isinstance(extra, dict):
            base["context"] = sanitize_log_payload(extra)
        if record.exc_info and record.exc_info[1]:
            base["error_type"] = type(record.exc_info[1]).__name__
        return json.dumps(base, default=str)


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonRedactingFormatter())
    root = logging.getLogger("cosmivo")
    root.handlers = [handler]
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    root.propagate = False


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(f"cosmivo.{name}")
