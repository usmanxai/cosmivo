"""Dedicated Python + Pipecat real-time Cosmivo voice engine entrypoint.

Runs outside Supabase Edge Functions as a separate stateful WebSocket media service
communicating with the FastAPI control plane and Supabase PostgreSQL.
"""

from __future__ import annotations

import importlib.util
from typing import Any

from engine.pipeline.runtime import CosmivoVoiceRuntime


def is_pipecat_available() -> bool:
    return importlib.util.find_spec("pipecat") is not None


class PipecatEngineRunner:
    """Adapter bridging Pipecat frame transport to CosmivoVoiceRuntime safety & turn controls."""

    def __init__(self, runtime: CosmivoVoiceRuntime) -> None:
        self.runtime = runtime
        self.pipecat_enabled = is_pipecat_available()

    async def start(self, *, session_id: str, agent_config: dict[str, Any]) -> dict[str, Any]:
        info = await self.runtime.start_session(session_id=session_id, agent_config=agent_config)
        return {**info, "engine": "pipecat" if self.pipecat_enabled else "cosmivo-async-pipeline"}
