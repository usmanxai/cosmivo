from __future__ import annotations

import asyncio
import hashlib
import hmac
import io
import math
import re
import struct
import wave
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from engine.adapters.base import (
    LLMProvider,
    LLMStreamEvent,
    LLMToolRequest,
    LLMUsage,
    NormalizedCallEvent,
    SpeechToTextProvider,
    STTTranscriptEvent,
    TelephonyDialResult,
    TelephonyProvider,
    TextToSpeechProvider,
    TTSAudioChunk,
)

_OPT_OUT_TRIGGERS = (
    "stop calling",
    "unsubscribe",
    "opt out",
    "opt-out",
    "do not call",
    "remove my number",
    "don't call",
    "कॉल मत",
    "बंद करो",
    "కాల్ చేయవద్దు",
    "ఆపండి",
)

_UNCERTAINTY_BY_LOCALE = {
    "en-IN": (
        "I do not have verified information on that in my workspace knowledge base, "
        "so I would not want to guess. I can note your question for a team specialist."
    ),
    "hi-IN": (
        "मेरे पास इस विषय की सत्यापित जानकारी अभी उपलब्ध नहीं है, इसलिए मैं गलत जानकारी नहीं दूँगा। "
        "मैं आपकी यह बात हमारी टीम तक पहुँचा सकता हूँ।"
    ),
    "te-IN": (
        "ఈ విషయంపై ధృవీకరించబడిన సమాచారం నా వద్ద ప్రస్తుతం లేదు, కాబట్టి నేను తప్పు సమాచారం ఇవ్వలేను. "
        "మీ ప్రశ్నను మా బృందానికి పంపగలను."
    ),
}

_OPT_OUT_ACK_BY_LOCALE = {
    "en-IN": (
        "Understood. I am marking your number as opted out immediately "
        "so you will not receive future calls. Thank you."
    ),
    "hi-IN": "जी बिल्कुल। मैं आपका नंबर तुरंत ऑप्ट-आउट सूची में जोड़ रहा हूँ ताकि भविष्य में कोई कॉल न आए। धन्यवाद।",
    "te-IN": "అర్థమైంది. మీ నంబర్‌ను వెంటనే ఆప్ట్-అవుట్ జాబితాలో చేరుస్తున్నాను, ఇకపై మీకు కాల్స్ రావు. ధన్యవాదాలు.",
}


def _synthesize_wav_tone(duration_ms: int = 240, sample_rate: int = 16000, freq_hz: float = 340.0) -> bytes:
    """Create a calm, valid WAV PCM16 audio frame for local browser voice playback verification."""
    num_samples = int(sample_rate * duration_ms / 1000)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            envelope = math.sin(math.pi * i / max(1, num_samples - 1))
            sample = int(2800 * envelope * math.sin(2.0 * math.pi * freq_hz * i / sample_rate))
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


class DevMockSTTAdapter(SpeechToTextProvider):
    """Development STT adapter supporting PCM audio length detection & explicit text transcripts."""

    def __init__(self, *, simulate_failure: bool = False) -> None:
        self.locale = "en-IN"
        self.sample_rate = 16000
        self.simulate_failure = simulate_failure
        self._buffer = bytearray()

    async def open(self, *, locale: str, sample_rate: int = 16000) -> None:
        self.locale = locale
        self.sample_rate = sample_rate
        self._buffer.clear()

    async def push_audio(self, audio_bytes: bytes) -> AsyncIterator[STTTranscriptEvent]:
        if self.simulate_failure:
            raise RuntimeError("Simulated STT provider disconnection")
        self._buffer.extend(audio_bytes)
        yield STTTranscriptEvent(text="...", is_final=False, confidence=0.72, locale=self.locale, latency_ms=12.0)

    async def partial(self, text_hint: str) -> STTTranscriptEvent:
        return STTTranscriptEvent(
            text=text_hint,
            is_final=False,
            confidence=0.82,
            locale=self.locale,
            latency_ms=15.0,
        )

    async def final(self, audio_or_text: bytes | str) -> STTTranscriptEvent:
        if self.simulate_failure:
            raise RuntimeError("Simulated STT provider timeout")
        if isinstance(audio_or_text, str):
            cleaned = audio_or_text.strip()
        else:
            byte_len = len(audio_or_text) + len(self._buffer)
            self._buffer.clear()
            if byte_len < 160:
                cleaned = ""
            else:
                cleaned = "Could you share pricing and availability details?"
        return STTTranscriptEvent(
            text=cleaned,
            is_final=True,
            confidence=0.96 if cleaned else 0.0,
            locale=self.locale,
            latency_ms=28.0,
        )

    async def close(self) -> None:
        self._buffer.clear()


class DevGroundedLLMAdapter(LLMProvider):
    """Grounded deterministic LLM adapter for P0 pilot verification when external LLM keys are absent."""

    def __init__(self, *, simulate_failure: bool = False) -> None:
        self.simulate_failure = simulate_failure
        self._cancelled_turns: set[str] = set()
        self._last_usage = LLMUsage(input_tokens=0, output_tokens=0, provider="mock", model="dev-grounded")

    async def stream_turn(
        self,
        *,
        turn_id: str,
        system_prompt: str,
        history: list[dict[str, str]],
        user_text: str,
        knowledge_snippets: list[dict[str, Any]],
        agent_config: dict[str, Any],
    ) -> AsyncIterator[LLMStreamEvent]:
        if self.simulate_failure:
            raise TimeoutError("Simulated LLM provider timeout")

        locale = str(agent_config.get("locale", "en-IN"))
        lowered = user_text.lower().strip()

        # Check opt-out first (FR-17)
        if any(trigger in lowered for trigger in _OPT_OUT_TRIGGERS):
            yield LLMStreamEvent(
                tool_request=self.tool_request("record_opt_out", {"reason": "caller_requested_opt_out"})
            )
            reply = _OPT_OUT_ACK_BY_LOCALE.get(locale, _OPT_OUT_ACK_BY_LOCALE["en-IN"])
        elif not lowered:
            reply = str(agent_config.get("fallback_message", "I could not hear anything. Are you still there?"))
        elif knowledge_snippets:
            top_content = str(knowledge_snippets[0]["content"]).strip()
            source_title = str(knowledge_snippets[0].get("source_title", "Business Knowledge"))
            if locale == "hi-IN":
                reply = f"{source_title} के अनुसार: {top_content}"
            elif locale == "te-IN":
                reply = f"{source_title} ప్రకారం: {top_content}"
            else:
                reply = f"Based on {source_title}: {top_content}"
        else:
            # Check if the caller is providing conversational details (name, budget, date, interest)
            is_data_reply = any(
                kw in lowered
                for kw in (
                    "my name is",
                    "i am ",
                    "interested",
                    "budget",
                    "rupees",
                    "inr",
                    "tomorrow",
                    "monday",
                    "tuesday",
                    "wednesday",
                    "thursday",
                    "friday",
                    "saturday",
                    "sunday",
                    "yes",
                    "haan",
                    "అవును",
                    "no",
                    "nahi",
                    "కాదు",
                    "call back",
                    "callback",
                )
            )
            if is_data_reply:
                objective = str(agent_config.get("objective", "assist with your inquiry")).strip()
                if locale == "hi-IN":
                    reply = f"धन्यवाद, मैंने यह जानकारी नोट कर ली है। क्या मैं आपकी {objective} में और कोई मदद कर सकता हूँ?"
                elif locale == "te-IN":
                    reply = f"ధన్యవాదాలు, నేను ఈ వివరాలను నమోదు చేసుకున్నాను. {objective} గురించి ఇంకా ఏమైనా సహాయం కావాలా?"
                else:
                    reply = (
                        f"Thank you, I have noted those details for your {objective}. "
                        "Is there anything else I can clarify?"
                    )
            else:
                # Grounding rule (FR-05): communicate uncertainty rather than fabricate facts
                reply = _UNCERTAINTY_BY_LOCALE.get(locale, _UNCERTAINTY_BY_LOCALE["en-IN"])

        # Enforce forbidden claims safeguard
        for claim in agent_config.get("forbidden_claims") or []:
            if claim and claim.lower() in reply.lower():
                reply = re.sub(re.escape(claim), "[redacted claim]", reply, flags=re.IGNORECASE)

        words = reply.split(" ")
        self._last_usage = LLMUsage(
            input_tokens=max(12, len(system_prompt.split()) + len(user_text.split())),
            output_tokens=len(words),
            provider="mock",
            model="dev-grounded",
        )
        for idx, word in enumerate(words):
            if turn_id in self._cancelled_turns:
                return
            token = word if idx == 0 else f" {word}"
            yield LLMStreamEvent(token=token, done=False)
            await asyncio.sleep(0.005)

        if turn_id not in self._cancelled_turns:
            yield LLMStreamEvent(token="", done=True, usage=self._last_usage)

    async def cancel(self, turn_id: str) -> None:
        self._cancelled_turns.add(turn_id)

    def tool_request(self, tool_name: str, arguments: dict[str, Any]) -> LLMToolRequest:
        return LLMToolRequest(tool_name=tool_name, arguments=arguments)

    def usage(self) -> LLMUsage:
        return self._last_usage


class DevMockTTSAdapter(TextToSpeechProvider):
    """Development TTS adapter producing valid 16kHz PCM WAV frames."""

    def __init__(self, *, simulate_failure: bool = False) -> None:
        self.simulate_failure = simulate_failure
        self._cancelled_turns: set[str] = set()

    async def stream_audio(
        self,
        *,
        turn_id: str,
        text: str,
        voice_id: str,
        locale: str,
    ) -> AsyncIterator[TTSAudioChunk]:
        if self.simulate_failure:
            raise RuntimeError("Simulated TTS synthesis error")
        if turn_id in self._cancelled_turns:
            return
        freq = 320.0 if "en" in locale else (370.0 if "hi" in locale else 410.0)
        wav = _synthesize_wav_tone(duration_ms=min(400, max(140, len(text) * 4)), freq_hz=freq)
        yield TTSAudioChunk(audio_bytes=wav, sample_rate=16000, codec="wav_pcm16", is_final=True)

    async def cancel(self, turn_id: str) -> None:
        self._cancelled_turns.add(turn_id)

    async def close(self) -> None:
        return None


class DevSandboxTelephonyAdapter(TelephonyProvider):
    """Explicit sandbox telephony adapter: verifies HMAC events and never dials live PSTN."""

    def __init__(self, *, webhook_secret: str = "sandbox-telephony-secret") -> None:
        self.webhook_secret = webhook_secret

    async def dial(
        self,
        *,
        call_id: str,
        to_e164: str,
        from_e164: str,
        callback_url: str,
        metadata: dict[str, Any],
    ) -> TelephonyDialResult:
        return TelephonyDialResult(
            provider_call_id=f"sbx_{uuid4().hex[:16]}",
            accepted=True,
            mode="sandbox",
            raw_status="dialing",
            metadata={"warning": "Sandbox telephony adapter; no real PSTN call placed"},
        )

    async def hangup(self, *, provider_call_id: str) -> bool:
        return True

    async def transfer(self, *, provider_call_id: str, destination_e164: str) -> bool:
        return False

    def verify_event(
        self,
        *,
        raw_body: bytes,
        signature: str | None,
        timestamp: str | None,
    ) -> bool:
        if not signature:
            return False
        provided = signature.removeprefix("sha256=").strip().lower()
        signed = f"{timestamp}.".encode() + raw_body if timestamp else raw_body
        expected = hmac.new(self.webhook_secret.encode("utf-8"), signed, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, provided)

    def normalize_status(self, payload: dict[str, Any]) -> NormalizedCallEvent:
        raw_status = str(payload.get("status", "failed")).lower()
        mapping = {
            "initiated": "dialing",
            "dialing": "dialing",
            "ringing": "ringing",
            "in-progress": "connected",
            "answered": "connected",
            "connected": "connected",
            "completed": "completed",
            "busy": "busy",
            "no-answer": "no_answer",
            "no_answer": "no_answer",
            "canceled": "canceled",
            "failed": "failed",
        }
        occurred_raw = payload.get("occurred_at")
        occurred_at = (
            datetime.fromisoformat(str(occurred_raw).replace("Z", "+00:00"))
            if occurred_raw
            else datetime.now(UTC)
        )
        return NormalizedCallEvent(
            provider="sandbox",
            provider_event_id=str(payload.get("event_id") or uuid4().hex),
            provider_call_id=str(payload.get("provider_call_id") or ""),
            normalized_status=mapping.get(raw_status, "failed"),
            occurred_at=occurred_at,
            failure_reason=payload.get("failure_reason"),
            connected_seconds=(
                int(payload["connected_seconds"]) if payload.get("connected_seconds") is not None else None
            ),
            payload=payload,
        )

    def media_handshake(
        self, *, session_id: str, codec: str = "pcm16", sample_rate: int = 16000
    ) -> dict[str, Any]:
        return {
            "session_id": session_id,
            "codec": codec,
            "sample_rate": sample_rate,
            "mode": "sandbox",
        }


class LiveExotelGuardAdapter(DevSandboxTelephonyAdapter):
    """Production Exotel adapter guard: fails closed unless live PSTN and credentials are enabled."""

    def __init__(
        self,
        *,
        allow_live_pstn: bool,
        account_sid: str,
        api_key: str,
        api_token: str,
        webhook_secret: str,
    ) -> None:
        super().__init__(webhook_secret=webhook_secret or account_sid)
        self.allow_live_pstn = allow_live_pstn
        self.account_sid = account_sid
        self.api_key = api_key
        self.api_token = api_token

    @property
    def is_configured(self) -> bool:
        return bool(self.allow_live_pstn and self.account_sid and self.api_key and self.api_token)

    async def dial(
        self,
        *,
        call_id: str,
        to_e164: str,
        from_e164: str,
        callback_url: str,
        metadata: dict[str, Any],
    ) -> TelephonyDialResult:
        if not self.is_configured:
            raise RuntimeError("LIVE_PSTN_DISABLED_OR_CREDENTIALS_MISSING")
        raise RuntimeError("EXOTEL_HTTP_ADAPTER_REQUIRES_VERIFIED_KYC_AND_STREAM_ENDPOINT")
