from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass(slots=True)
class STTTranscriptEvent:
    text: str
    is_final: bool
    confidence: float = 0.95
    locale: str = "en-IN"
    latency_ms: float = 0.0


@dataclass(slots=True)
class LLMToolRequest:
    tool_name: str
    arguments: dict[str, Any]


@dataclass(slots=True)
class LLMUsage:
    input_tokens: int = 0
    output_tokens: int = 0
    provider: str = "mock"
    model: str = "dev-grounded"


@dataclass(slots=True)
class LLMStreamEvent:
    token: str = ""
    done: bool = False
    tool_request: LLMToolRequest | None = None
    usage: LLMUsage | None = None


@dataclass(slots=True)
class TTSAudioChunk:
    audio_bytes: bytes
    sample_rate: int = 16000
    codec: str = "pcm16"
    is_final: bool = False


@dataclass(slots=True)
class TelephonyDialResult:
    provider_call_id: str
    accepted: bool
    mode: str  # "sandbox" | "live"
    raw_status: str = "dialing"
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class NormalizedCallEvent:
    provider: str
    provider_event_id: str
    provider_call_id: str
    normalized_status: str
    occurred_at: datetime
    failure_reason: str | None = None
    connected_seconds: int | None = None
    payload: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class PipelineTurnTimestamps:
    turn_id: str
    speech_detected_at: str | None = None
    transcription_completed_at: str | None = None
    llm_started_at: str | None = None
    first_llm_token_at: str | None = None
    tts_started_at: str | None = None
    first_audio_response_at: str | None = None
    end_of_turn_to_first_audio_ms: int | None = None
    interruption_stop_ms: int | None = None


class SpeechToTextProvider(ABC):
    @abstractmethod
    async def open(self, *, locale: str, sample_rate: int = 16000) -> None: ...

    @abstractmethod
    def push_audio(self, audio_bytes: bytes) -> AsyncIterator[STTTranscriptEvent]: ...

    @abstractmethod
    async def partial(self, text_hint: str) -> STTTranscriptEvent: ...

    @abstractmethod
    async def final(self, audio_or_text: bytes | str) -> STTTranscriptEvent: ...

    @abstractmethod
    async def close(self) -> None: ...


class LLMProvider(ABC):
    @abstractmethod
    def stream_turn(
        self,
        *,
        turn_id: str,
        system_prompt: str,
        history: list[dict[str, str]],
        user_text: str,
        knowledge_snippets: list[dict[str, Any]],
        agent_config: dict[str, Any],
    ) -> AsyncIterator[LLMStreamEvent]: ...

    @abstractmethod
    async def cancel(self, turn_id: str) -> None: ...

    @abstractmethod
    def tool_request(self, tool_name: str, arguments: dict[str, Any]) -> LLMToolRequest: ...

    @abstractmethod
    def usage(self) -> LLMUsage: ...


class TextToSpeechProvider(ABC):
    @abstractmethod
    def stream_audio(
        self,
        *,
        turn_id: str,
        text: str,
        voice_id: str,
        locale: str,
    ) -> AsyncIterator[TTSAudioChunk]: ...

    @abstractmethod
    async def cancel(self, turn_id: str) -> None: ...

    @abstractmethod
    async def close(self) -> None: ...


class TelephonyProvider(ABC):
    @abstractmethod
    async def dial(
        self,
        *,
        call_id: str,
        to_e164: str,
        from_e164: str,
        callback_url: str,
        metadata: dict[str, Any],
    ) -> TelephonyDialResult: ...

    @abstractmethod
    async def hangup(self, *, provider_call_id: str) -> bool: ...

    @abstractmethod
    async def transfer(self, *, provider_call_id: str, destination_e164: str) -> bool: ...

    @abstractmethod
    def verify_event(
        self,
        *,
        raw_body: bytes,
        signature: str | None,
        timestamp: str | None,
    ) -> bool: ...

    @abstractmethod
    def normalize_status(self, payload: dict[str, Any]) -> NormalizedCallEvent: ...

    @abstractmethod
    def media_handshake(self, *, session_id: str, codec: str = "pcm16", sample_rate: int = 16000) -> dict[str, Any]: ...


class VoicePipelineRuntime(ABC):
    @abstractmethod
    async def start_session(self, *, session_id: str, agent_config: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def interrupt(self, *, turn_id: str) -> int: ...

    @abstractmethod
    async def terminate(self, *, reason: str) -> dict[str, Any]: ...

    @abstractmethod
    def emit_metrics(self) -> list[dict[str, Any]]: ...
