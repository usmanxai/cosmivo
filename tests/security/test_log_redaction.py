from __future__ import annotations

from app.core.logging import redact_text, sanitize_log_payload


def test_operational_log_redaction() -> None:
    raw = "Calling +919876543210 for user alice@example.com with key csmv_live_secret123456 and sb_secret_demo_key_123"
    redacted = redact_text(raw)
    assert "9876543210" not in redacted
    assert "3210" in redacted
    assert "alice@" not in redacted
    assert "csmv_live_secret123456" not in redacted
    assert "sb_secret_demo_key_123" not in redacted

    payload = sanitize_log_payload(
        {
            "phone_e164": "+919876543210",
            "transcript": "Hello my OTP is 1234",
            "status": "completed",
        }
    )
    assert payload["phone_e164"] == "[REDACTED]"
    assert payload["transcript"] == "[REDACTED]"
    assert payload["status"] == "completed"
