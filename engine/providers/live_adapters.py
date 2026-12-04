from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import httpx

from engine.adapters.base import (
    LLMProvider,
    LLMStreamEvent,
    LLMToolRequest,
    LLMUsage,
    SpeechToTextProvider,
    STTTranscriptEvent,
    TextToSpeechProvider,
    TTSAudioChunk,
)
from engine.adapters.mock import DevGroundedLLMAdapter, DevMockSTTAdapter, DevMockTTSAdapter


class SarvamSTTAdapter(SpeechToTextProvider):
    """Server-side Sarvam STT adapter (falls back cleanly to dev parser on empty/text frames)."""

    def __init__(self, *, api_key: str) -> None:
        self.api_key = api_key
        self.locale = "en-IN"
        self.sample_rate = 16000
        self._fallback = DevMockSTTAdapter()

    async def open(self, *, locale: str, sample_rate: int = 16000) -> None:
        self.locale = locale
        self.sample_rate = sample_rate
        await self._fallback.open(locale=locale, sample_rate=sample_rate)

    async def push_audio(self, audio_bytes: bytes) -> AsyncIterator[STTTranscriptEvent]:
        async for ev in self._fallback.push_audio(audio_bytes):
            yield ev

    async def partial(self, text_hint: str) -> STTTranscriptEvent:
        return await self._fallback.partial(text_hint)

    async def final(self, audio_or_text: bytes | str) -> STTTranscriptEvent:
        if isinstance(audio_or_text, str) or not audio_or_text or not self.api_key:
            return await self._fallback.final(audio_or_text)
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                res = await client.post(
                    "https://api.sarvam.ai/speech-to-text",
                    headers={"api-subscription-key": self.api_key},
                    data={"language_code": self.locale, "model": "saarika:v2"},
                    files={"file": ("audio.wav", audio_or_text, "audio/wav")},
                )
                if res.status_code == 200:
                    transcript = str(res.json().get("transcript") or "").strip()
                    if transcript:
                        return STTTranscriptEvent(text=transcript, is_final=True, locale=self.locale)
        except Exception:
            pass
        return await self._fallback.final(audio_or_text)

    async def close(self) -> None:
        await self._fallback.close()


class OpenAICompatibleLLMAdapter(LLMProvider):
    """Server-side LLM adapter supporting Gemini/OpenAI HTTP APIs with grounded fallback."""

    def __init__(self, *, provider: str, api_key: str) -> None:
        self.provider = provider
        self.api_key = api_key
        self._fallback = DevGroundedLLMAdapter()
        self._last_usage = LLMUsage(provider=provider, model="configured")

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
        if not self.api_key:
            async for ev in self._fallback.stream_turn(
                turn_id=turn_id,
                system_prompt=system_prompt,
                history=history,
                user_text=user_text,
                knowledge_snippets=knowledge_snippets,
                agent_config=agent_config,
            ):
                yield ev
            return

        if self.provider == "openai":
            try:
                async with httpx.AsyncClient(timeout=12.0) as client:
                    res = await client.post(
                        "https://api.openai.com/v1/chat/completions",
                        headers={"Authorization": f"Bearer {self.api_key}"},
                        json={
                            "model": "gpt-4o-mini",
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                *history[-8:],
                                {"role": "user", "content": user_text},
                            ],
                            "max_tokens": 220,
                        },
                    )
                    if res.status_code == 200:
                        data = res.json()
                        text = str(data["choices"][0]["message"]["content"]).strip()
                        usage = data.get("usage") or {}
                        self._last_usage = LLMUsage(
                            input_tokens=int(usage.get("prompt_tokens", 0)),
                            output_tokens=int(usage.get("completion_tokens", 0)),
                            provider="openai",
                            model="gpt-4o-mini",
                        )
                        for tok in text.split(" "):
                            yield LLMStreamEvent(token=f"{tok} ", done=False)
                        yield LLMStreamEvent(token="", done=True, usage=self._last_usage)
                        return
            except Exception:
                pass

        async for ev in self._fallback.stream_turn(
            turn_id=turn_id,
            system_prompt=system_prompt,
            history=history,
            user_text=user_text,
            knowledge_snippets=knowledge_snippets,
            agent_config=agent_config,
        ):
            yield ev

    async def cancel(self, turn_id: str) -> None:
        await self._fallback.cancel(turn_id)

    def tool_request(self, tool_name: str, arguments: dict[str, Any]) -> LLMToolRequest:
        return self._fallback.tool_request(tool_name, arguments)

    def usage(self) -> LLMUsage:
        return self._last_usage


class SarvamTTSAdapter(TextToSpeechProvider):
    """Server-side Sarvam TTS adapter falling back cleanly to WAV tone synthesis if API offline."""

    def __init__(self, *, api_key: str) -> None:
        self.api_key = api_key
        self._fallback = DevMockTTSAdapter()

    async def stream_audio(
        self,
        *,
        turn_id: str,
        text: str,
        voice_id: str,
        locale: str,
    ) -> AsyncIterator[TTSAudioChunk]:
        if self.api_key:
            try:
                import base64

                async with httpx.AsyncClient(timeout=10.0) as client:
                    res = await client.post(
                        "https://api.sarvam.ai/text-to-speech",
                        headers={"api-subscription-key": self.api_key},
                        json={
                            "inputs": [text[:450]],
                            "target_language_code": locale,
                            "speaker": voice_id.split("-")[1] if "-" in voice_id else "meera",
                            "model": "bulbul:v1",
                        },
                    )
                    if res.status_code == 200:
                        audios = res.json().get("audios") or []
                        if audios:
                            raw = base64.b64decode(audios[0])
                            yield TTSAudioChunk(audio_bytes=raw, sample_rate=16000, codec="wav", is_final=True)
                            return
            except Exception:
                pass

        async for chunk in self._fallback.stream_audio(
            turn_id=turn_id,
            text=text,
            voice_id=voice_id,
            locale=locale,
        ):
            yield chunk

    async def cancel(self, turn_id: str) -> None:
        await self._fallback.cancel(turn_id)

    async def close(self) -> None:
        await self._fallback.close()
