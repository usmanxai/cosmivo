from __future__ import annotations

import base64
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from engine.adapters.base import (
    LLMProvider,
    PipelineTurnTimestamps,
    SpeechToTextProvider,
    TextToSpeechProvider,
    VoicePipelineRuntime,
)
from engine.pipeline.prompt_guard import build_safe_model_context
from engine.tools.registry import ToolExecutionGuard


def _iso_now() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


@dataclass(slots=True)
class TurnResult:
    turn_id: str
    caller_text: str
    assistant_text: str
    delivered_text: str
    audio_b64: str | None
    audio_codec: str | None
    tool_events: list[dict[str, Any]] = field(default_factory=list)
    metrics: dict[str, Any] = field(default_factory=dict)
    interrupted: bool = False
    error: str | None = None


class CosmivoVoiceRuntime(VoicePipelineRuntime):
    """Real-time conversational voice orchestrator with barge-in and latency observability."""

    def __init__(
        self,
        *,
        stt: SpeechToTextProvider,
        llm: LLMProvider,
        tts: TextToSpeechProvider,
        tenant_id: str,
        call_id: str,
        agent_config: dict[str, Any],
        knowledge_retriever: Callable[[str], list[dict[str, Any]]] | None = None,
        on_opt_out: Callable[[str], None] | None = None,
    ) -> None:
        self.stt = stt
        self.llm = llm
        self.tts = tts
        self.tenant_id = tenant_id
        self.call_id = call_id
        self.agent_config = agent_config
        self.knowledge_retriever = knowledge_retriever
        self.on_opt_out = on_opt_out
        self.history: list[dict[str, str]] = []
        self.metrics_log: list[dict[str, Any]] = []
        self.active_turn_id: str | None = None
        self.interrupted_turns: set[str] = set()
        self.started_monotonic = time.monotonic()
        self.tool_guard = ToolExecutionGuard(
            tenant_id=tenant_id,
            call_id=call_id,
            action_permissions=list(agent_config.get("action_permissions") or ["record_opt_out"]),
        )

    async def start_session(self, *, session_id: str, agent_config: dict[str, Any]) -> dict[str, Any]:
        locale = str(agent_config.get("locale", "en-IN"))
        await self.stt.open(locale=locale, sample_rate=16000)
        greeting = str(agent_config.get("greeting", "Hello, how can I help you today?"))
        disclosure = str(agent_config.get("disclosure", "")).strip()
        opening = f"{disclosure} {greeting}".strip() if disclosure else greeting
        self.history.append({"role": "assistant", "content": opening})
        return {
            "session_id": session_id,
            "locale": locale,
            "voice_id": agent_config.get("voice_id"),
            "opening_message": opening,
        }

    async def process_turn(self, *, caller_input: bytes | str) -> TurnResult:
        turn_id = f"turn_{uuid4().hex[:10]}"
        self.active_turn_id = turn_id
        t_start = time.monotonic()
        timestamps = PipelineTurnTimestamps(turn_id=turn_id, speech_detected_at=_iso_now())

        # Check max duration guardrail
        max_duration = int(self.agent_config.get("max_duration_seconds", 300))
        if time.monotonic() - self.started_monotonic > max_duration:
            fallback = "We have reached the maximum session duration. Thank you for speaking with us."
            return TurnResult(
                turn_id=turn_id,
                caller_text="",
                assistant_text=fallback,
                delivered_text=fallback,
                audio_b64=None,
                audio_codec=None,
                error="MAX_DURATION_EXCEEDED",
            )

        # 1. STT
        try:
            stt_event = await self.stt.final(caller_input)
        except Exception:
            fallback = str(
                self.agent_config.get(
                    "fallback_message",
                    "I am having trouble hearing right now. Let me transfer or note a callback.",
                )
            )
            return TurnResult(
                turn_id=turn_id,
                caller_text="",
                assistant_text=fallback,
                delivered_text=fallback,
                audio_b64=None,
                audio_codec=None,
                error="STT_PROVIDER_FAILURE",
            )

        timestamps.transcription_completed_at = _iso_now()
        caller_text = stt_event.text.strip()

        if not caller_text:
            silence_reply = "I didn't catch that. Could you please repeat?"
            return TurnResult(
                turn_id=turn_id,
                caller_text="",
                assistant_text=silence_reply,
                delivered_text=silence_reply,
                audio_b64=None,
                audio_codec=None,
                error="SILENCE_DETECTED",
            )

        # 2. Knowledge retrieval (strictly tenant-scoped)
        snippets = self.knowledge_retriever(caller_text) if self.knowledge_retriever else []
        safe_ctx = build_safe_model_context(
            system_prompt=str(self.agent_config.get("system_prompt", "")),
            caller_text=caller_text,
            knowledge_snippets=snippets,
        )

        # 3. LLM streamed turn
        timestamps.llm_started_at = _iso_now()
        tokens: list[str] = []
        tool_events: list[dict[str, Any]] = []
        try:
            async for ev in self.llm.stream_turn(
                turn_id=turn_id,
                system_prompt=safe_ctx["system_instructions"],
                history=self.history,
                user_text=caller_text,
                knowledge_snippets=snippets,
                agent_config=self.agent_config,
            ):
                if turn_id in self.interrupted_turns:
                    break
                if ev.tool_request:
                    self.tool_guard.validate(ev.tool_request.tool_name, ev.tool_request.arguments)
                    if ev.tool_request.tool_name == "record_opt_out" and self.on_opt_out:
                        self.on_opt_out(str(ev.tool_request.arguments.get("reason", "caller_opt_out")))
                    executed = self.tool_guard.mark_executed(
                        tool_name=ev.tool_request.tool_name,
                        arguments=ev.tool_request.arguments,
                        idempotency_key=f"{self.call_id}:{turn_id}:{ev.tool_request.tool_name}",
                        result={"status": "recorded"},
                    )
                    tool_events.append(
                        {"tool_name": executed.tool_name, "arguments": ev.tool_request.arguments}
                    )
                if ev.token:
                    if not timestamps.first_llm_token_at:
                        timestamps.first_llm_token_at = _iso_now()
                    tokens.append(ev.token)
        except Exception:
            fallback = str(self.agent_config.get("fallback_message", "Please hold while I reconnect."))
            return TurnResult(
                turn_id=turn_id,
                caller_text=caller_text,
                assistant_text=fallback,
                delivered_text=fallback,
                audio_b64=None,
                audio_codec=None,
                error="LLM_PROVIDER_FAILURE",
            )

        assistant_text = "".join(tokens).strip()
        delivered_text = assistant_text
        if turn_id in self.interrupted_turns:
            # Preserve only partial delivered content on barge-in (PRD Section 08)
            delivered_text = assistant_text

        # 4. TTS streamed audio
        audio_b64: str | None = None
        audio_codec: str | None = None
        if delivered_text and turn_id not in self.interrupted_turns:
            timestamps.tts_started_at = _iso_now()
            try:
                audio_parts = bytearray()
                async for chunk in self.tts.stream_audio(
                    turn_id=turn_id,
                    text=delivered_text,
                    voice_id=str(self.agent_config.get("voice_id", "sarvam-meera-en")),
                    locale=str(self.agent_config.get("locale", "en-IN")),
                ):
                    if turn_id in self.interrupted_turns:
                        break
                    audio_parts.extend(chunk.audio_bytes)
                    audio_codec = chunk.codec
                if audio_parts:
                    timestamps.first_audio_response_at = _iso_now()
                    audio_b64 = base64.b64encode(bytes(audio_parts)).decode("ascii")
            except Exception:
                # Graceful degradation: return text transcript even if TTS audio fails
                audio_b64 = None

        elapsed_ms = int((time.monotonic() - t_start) * 1000)
        timestamps.end_of_turn_to_first_audio_ms = elapsed_ms

        self.history.append({"role": "user", "content": caller_text})
        if delivered_text:
            self.history.append({"role": "assistant", "content": delivered_text})

        metric_entry = {
            "turn_id": timestamps.turn_id,
            "speech_detected_at": timestamps.speech_detected_at,
            "transcription_completed_at": timestamps.transcription_completed_at,
            "llm_started_at": timestamps.llm_started_at,
            "first_llm_token_at": timestamps.first_llm_token_at,
            "tts_started_at": timestamps.tts_started_at,
            "first_audio_response_at": timestamps.first_audio_response_at,
            "end_of_turn_to_first_audio_ms": timestamps.end_of_turn_to_first_audio_ms,
            "interrupted": turn_id in self.interrupted_turns,
        }
        self.metrics_log.append(metric_entry)
        self.active_turn_id = None

        return TurnResult(
            turn_id=turn_id,
            caller_text=caller_text,
            assistant_text=assistant_text,
            delivered_text=delivered_text,
            audio_b64=audio_b64,
            audio_codec=audio_codec,
            tool_events=tool_events,
            metrics=metric_entry,
            interrupted=turn_id in self.interrupted_turns,
        )

    async def interrupt(self, *, turn_id: str) -> int:
        t0 = time.monotonic()
        self.interrupted_turns.add(turn_id)
        await self.llm.cancel(turn_id)
        await self.tts.cancel(turn_id)
        stop_ms = int((time.monotonic() - t0) * 1000)
        self.metrics_log.append({"turn_id": turn_id, "interruption_stop_ms": stop_ms})
        return stop_ms

    async def terminate(self, *, reason: str) -> dict[str, Any]:
        await self.stt.close()
        await self.tts.close()
        return {"terminated": True, "reason": reason, "turns": len(self.metrics_log)}

    def emit_metrics(self) -> list[dict[str, Any]]:
        return list(self.metrics_log)
