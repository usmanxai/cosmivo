from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from typing import Any

OUTCOME_TAXONOMY = (
    "qualified",
    "not_qualified",
    "callback_requested",
    "appointment_requested",
    "information_delivered",
    "opt_out",
    "unresolved",
    "technical_failure",
)

_BUDGET_RE = re.compile(r"(?:rs\.?|inr|₹)?\s*(\d[\d,]{1,9})(?:\s*(k|lakh|lakhs))?", re.IGNORECASE)
_DATE_ISO_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_NAME_RE = re.compile(
    r"(?:my name is|this is|i am|నా పేరు|मेरा नाम)\s+([A-Za-z]{2,25}(?:\s+[A-Za-z]{2,25})?)",
    re.IGNORECASE,
)
_NON_NAME_WORDS = {
    "interested",
    "not",
    "calling",
    "looking",
    "here",
    "busy",
    "available",
    "sure",
    "okay",
    "sorry",
    "definitely",
    "ready",
    "fine",
    "good",
}


@dataclass(slots=True)
class ExtractionValidationResult:
    extraction: dict[str, Any]
    valid: bool
    review_required: bool
    review_reason: str | None
    disposition: str
    summary: str


def _parse_boolean(text: str) -> bool | None:
    low = text.lower()
    if any(w in low for w in ("not interested", "decline", "nahi", "కాదు", "no thanks")) or re.search(
        r"\bno\b", low
    ):
        return False
    if any(w in low for w in ("yes", "interested", "sure", "definitely", "haan", "అవును", "confirm")):
        return True
    return None


def _parse_budget(text: str) -> int | None:
    match = _BUDGET_RE.search(text)
    if not match:
        return None
    raw = int(match.group(1).replace(",", ""))
    suffix = (match.group(2) or "").lower()
    if suffix == "k":
        raw *= 1000
    elif suffix in {"lakh", "lakhs"}:
        raw *= 100000
    return raw


def _validate_field_value(value: Any, field_def: dict[str, Any]) -> tuple[bool, Any, str | None]:
    ftype = field_def.get("type", "string")
    if value is None or value == "":
        if field_def.get("required"):
            return False, None, f"Missing required field '{field_def.get('name')}'"
        return True, None, None

    if ftype == "string":
        if not isinstance(value, str):
            return False, value, f"Field '{field_def.get('name')}' must be string"
        return True, value.strip(), None

    if ftype == "number":
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            try:
                num = float(str(value))
                return True, int(num) if num.is_integer() else num, None
            except ValueError:
                return False, value, f"Field '{field_def.get('name')}' must be a valid number"
        return True, value, None

    if ftype == "boolean":
        if isinstance(value, bool):
            return True, value, None
        return False, value, f"Field '{field_def.get('name')}' must be boolean"

    if ftype == "date":
        if isinstance(value, str):
            try:
                date.fromisoformat(value)
                return True, value, None
            except ValueError:
                return False, value, f"Field '{field_def.get('name')}' must be ISO date YYYY-MM-DD"
        return False, value, f"Field '{field_def.get('name')}' must be ISO date"

    if ftype == "enum":
        allowed = field_def.get("enum_values") or []
        if value not in allowed:
            return False, value, f"Field '{field_def.get('name')}' must be one of {allowed}"
        return True, value, None

    return False, value, f"Unsupported schema type '{ftype}'"


def validate_extraction_payload(
    *,
    schema: list[dict[str, Any]],
    candidate: dict[str, Any],
) -> tuple[bool, bool, str | None, dict[str, Any]]:
    """Validate extracted values against configured schema. Never fabricate missing values."""
    normalized: dict[str, Any] = {}
    errors: list[str] = []
    for field_def in schema:
        fname = str(field_def["name"])
        raw_val = candidate.get(fname)
        ok, clean_val, err = _validate_field_value(raw_val, field_def)
        if not ok and err:
            errors.append(err)
        if clean_val is not None:
            normalized[fname] = clean_val
    valid = len(errors) == 0
    return valid, not valid, "; ".join(errors) if errors else None, normalized


def extract_and_summarize_call(
    *,
    transcript_segments: list[dict[str, Any]],
    agent_config: dict[str, Any],
    call_status: str,
    explicit_opt_out: bool = False,
) -> ExtractionValidationResult:
    caller_lines = [
        str(seg.get("text", "")).strip()
        for seg in transcript_segments
        if seg.get("speaker") == "caller" and not seg.get("is_partial")
    ]
    agent_lines = [
        str(seg.get("text", "")).strip()
        for seg in transcript_segments
        if seg.get("speaker") == "agent" and not seg.get("is_partial")
    ]
    joined_caller = " ".join(caller_lines)

    # Determine outcome disposition taxonomy (PRD Section 05)
    if explicit_opt_out or any(
        t in joined_caller.lower() for t in ("opt out", "stop calling", "do not call", "unsubscribe")
    ):
        disposition = "opt_out"
    elif call_status == "failed":
        disposition = "technical_failure"
    elif any(w in joined_caller.lower() for w in ("appointment", "book", "slot", "schedule meeting")):
        disposition = "appointment_requested"
    elif any(w in joined_caller.lower() for w in ("callback", "call back", "call later")):
        disposition = "callback_requested"
    elif _parse_boolean(joined_caller) is True:
        disposition = "qualified"
    elif _parse_boolean(joined_caller) is False:
        disposition = "not_qualified"
    elif agent_lines and caller_lines:
        disposition = "information_delivered"
    else:
        disposition = "unresolved"

    # Extract only explicitly observed values; never invent missing required fields
    schema = list(agent_config.get("extraction_schema") or [])
    candidate: dict[str, Any] = {}
    for field_def in schema:
        fname = str(field_def["name"])
        ftype = str(field_def.get("type", "string"))
        if fname in {"customer_name", "name", "lead_name"} and ftype == "string":
            m = _NAME_RE.search(joined_caller)
            if m:
                words = [w for w in m.group(1).strip().split() if w.lower() not in _NON_NAME_WORDS]
                if words:
                    candidate[fname] = " ".join(words)
        elif ftype == "boolean" and fname in {"interested", "qualified", "consent_confirmed"}:
            parsed_bool = _parse_boolean(joined_caller)
            if parsed_bool is not None:
                candidate[fname] = parsed_bool
        elif ftype == "number" and any(k in fname for k in ("budget", "amount", "price", "quantity")):
            parsed_num = _parse_budget(joined_caller)
            if parsed_num is not None:
                candidate[fname] = parsed_num
        elif ftype == "date":
            m_date = _DATE_ISO_RE.search(joined_caller)
            if m_date:
                candidate[fname] = m_date.group(1)
        elif fname == "notes" and ftype == "string" and joined_caller:
            candidate[fname] = joined_caller[:400]

    valid, review_required, review_reason, clean_extraction = validate_extraction_payload(
        schema=schema,
        candidate=candidate,
    )

    if not caller_lines and not agent_lines:
        summary = f"Conversation ended with status '{call_status}' and no spoken transcript."
    else:
        summary = (
            f"Disposition: {disposition}. Caller turns: {len(caller_lines)}; "
            f"Agent turns: {len(agent_lines)}. "
            + (f"Latest caller remark: \"{caller_lines[-1][:140]}\"" if caller_lines else "")
        ).strip()

    return ExtractionValidationResult(
        extraction=clean_extraction,
        valid=valid,
        review_required=review_required,
        review_reason=review_reason,
        disposition=disposition,
        summary=summary,
    )
