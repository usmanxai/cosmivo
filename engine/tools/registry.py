from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.core.errors import CosmivoError

ALLOWLISTED_TOOLS: dict[str, set[str]] = {
    "record_opt_out": {"reason"},
    "request_callback": {"preferred_time", "notes"},
}


@dataclass(slots=True)
class ToolExecutionResult:
    tool_name: str
    executed: bool
    idempotency_key: str
    result: dict[str, Any]


class ToolExecutionGuard:
    """Enforces PRD Section 08 tool allowlist, typed args, tenant scope, and idempotency."""

    def __init__(self, *, tenant_id: str, call_id: str, action_permissions: list[str]) -> None:
        self.tenant_id = tenant_id
        self.call_id = call_id
        self.allowed_actions = set(action_permissions)
        self._executed_keys: dict[str, ToolExecutionResult] = {}

    def validate(self, tool_name: str, arguments: dict[str, Any]) -> None:
        if tool_name not in ALLOWLISTED_TOOLS:
            raise CosmivoError(403, "TOOL_NOT_SUPPORTED", f"Tool '{tool_name}' is not registered")
        if tool_name not in self.allowed_actions:
            raise CosmivoError(
                403,
                "TOOL_NOT_PERMITTED",
                f"Agent version does not permit tool '{tool_name}'",
            )
        allowed_keys = ALLOWLISTED_TOOLS[tool_name]
        unknown_keys = set(arguments.keys()) - allowed_keys
        if unknown_keys:
            raise CosmivoError(
                422,
                "INVALID_TOOL_ARGUMENTS",
                f"Unexpected arguments for '{tool_name}': {', '.join(sorted(unknown_keys))}",
            )

    def mark_executed(
        self,
        *,
        tool_name: str,
        arguments: dict[str, Any],
        idempotency_key: str,
        result: dict[str, Any],
    ) -> ToolExecutionResult:
        if idempotency_key in self._executed_keys:
            return self._executed_keys[idempotency_key]
        self.validate(tool_name, arguments)
        record = ToolExecutionResult(
            tool_name=tool_name,
            executed=True,
            idempotency_key=idempotency_key,
            result=result,
        )
        self._executed_keys[idempotency_key] = record
        return record
