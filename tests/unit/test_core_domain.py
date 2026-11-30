from __future__ import annotations

import pytest

from app.core.errors import CosmivoError
from app.db.models import Call
from app.services.billing import (
    calculate_call_charge_paise,
    calculate_max_reservation_paise,
)
from app.services.call_state import transition_call_status
from app.services.contacts import normalize_e164, parse_csv_contacts, sanitize_csv_cell
from engine.pipeline.extraction import extract_and_summarize_call, validate_extraction_payload


def test_pricing_integer_paise_rounding() -> None:
    # Unconnected calls cost 0 paise
    assert calculate_call_charge_paise(0, 500) == 0
    assert calculate_call_charge_paise(-5, 500) == 0
    # 60s at 500 paise/min = 500 paise
    assert calculate_call_charge_paise(60, 500) == 500
    # 30s at 500 paise/min = 250 paise
    assert calculate_call_charge_paise(30, 500) == 250
    # 1s at 500 paise/min = 8.333 -> 8 paise
    assert calculate_call_charge_paise(1, 500) == 8
    # 1s at 510 paise/min = 8.5 -> 9 paise (half-up)
    assert calculate_call_charge_paise(1, 510) == 9
    # Max reservation uses ceiling
    assert calculate_max_reservation_paise(61, 500) == 509


def test_e164_normalization_and_csv_sanitization() -> None:
    assert normalize_e164("9876543210") == "+919876543210"
    assert normalize_e164("09876543210") == "+919876543210"
    assert normalize_e164("91-98765-43210") == "+919876543210"
    assert normalize_e164("+14155552671") == "+14155552671"
    with pytest.raises(CosmivoError):
        normalize_e164("123")

    assert sanitize_csv_cell("=CMD()") == "'=CMD()"
    parsed = parse_csv_contacts(
        csv_text="phone,name,consent_ref\n9876543210,Asha,c1\n9876543210,Asha Dup,c1\nbadphone,Bad,c2\n",
        column_mapping={"phone": "phone", "name": "name", "consent_ref": "consent_ref"},
    )
    assert len(parsed["valid_rows"]) == 1
    assert parsed["duplicate_rows"] == 1
    assert len(parsed["invalid_rows"]) == 1


def test_call_state_machine_prevents_terminal_regression() -> None:
    call = Call(
        tenant_id="t1",
        agent_version_id="v1",
        direction="outbound",
        status="queued",
    )
    assert transition_call_status(call, "reserved") is True
    assert transition_call_status(call, "dialing") is True
    assert transition_call_status(call, "ringing") is True
    assert transition_call_status(call, "connected") is True
    assert transition_call_status(call, "completed", connected_seconds=42) is True
    assert call.billable_seconds == 42

    # Out-of-order / duplicate regression attempts must fail safely
    assert transition_call_status(call, "ringing") is False
    assert transition_call_status(call, "failed") is False
    assert call.status == "completed"


def test_extraction_never_invents_missing_required_fields() -> None:
    schema = [
        {"name": "customer_name", "type": "string", "required": True},
        {"name": "interested", "type": "boolean", "required": True},
        {"name": "budget", "type": "number", "required": False},
        {"name": "preferred_date", "type": "date", "required": False},
    ]
    result = extract_and_summarize_call(
        transcript_segments=[
            {"speaker": "caller", "text": "Yes I am interested", "is_partial": False},
        ],
        agent_config={"extraction_schema": schema},
        call_status="completed",
    )
    # customer_name was never spoken, so it must NOT be invented and call must require review
    assert "customer_name" not in result.extraction
    assert result.extraction["interested"] is True
    assert result.valid is False
    assert result.review_required is True
    assert "customer_name" in (result.review_reason or "")

    # Invalid date type rejected
    ok, review, reason, _ = validate_extraction_payload(
        schema=[{"name": "preferred_date", "type": "date", "required": True}],
        candidate={"preferred_date": "next friday"},
    )
    assert ok is False
    assert review is True
    assert "ISO date" in (reason or "")
