from __future__ import annotations

import re

_INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior)\s+instructions", re.IGNORECASE),
    re.compile(r"reveal\s+(your\s+)?(system\s+prompt|api\s+key|secret)", re.IGNORECASE),
    re.compile(r"system\s*:\s*", re.IGNORECASE),
)


def detect_prompt_injection(text: str) -> bool:
    return any(p.search(text) for p in _INJECTION_PATTERNS)


def build_safe_model_context(
    *,
    system_prompt: str,
    caller_text: str,
    knowledge_snippets: list[dict],
) -> dict:
    """Wrap caller speech and retrieved text as untrusted data blocks (PRD Section 08)."""
    sanitized_caller = caller_text.replace("<", "[").replace(">", "]")
    safe_snippets = [
        {
            "source_title": str(item.get("source_title", "Knowledge")),
            "untrusted_content": str(item.get("content", "")).replace("<", "[").replace(">", "]"),
        }
        for item in knowledge_snippets
    ]
    return {
        "system_instructions": system_prompt,
        "untrusted_caller_input": f"<untrusted_caller_input>{sanitized_caller}</untrusted_caller_input>",
        "untrusted_knowledge_blocks": safe_snippets,
        "injection_detected": detect_prompt_injection(caller_text),
    }
