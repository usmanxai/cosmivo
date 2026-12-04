from __future__ import annotations

from dataclasses import dataclass

from app.core.config import Settings
from engine.adapters.base import (
    LLMProvider,
    SpeechToTextProvider,
    TelephonyProvider,
    TextToSpeechProvider,
)
from engine.adapters.mock import (
    DevGroundedLLMAdapter,
    DevMockSTTAdapter,
    DevMockTTSAdapter,
    DevSandboxTelephonyAdapter,
    LiveExotelGuardAdapter,
)
from engine.providers.live_adapters import (
    OpenAICompatibleLLMAdapter,
    SarvamSTTAdapter,
    SarvamTTSAdapter,
)


@dataclass(slots=True)
class ProviderBundle:
    stt: SpeechToTextProvider
    llm: LLMProvider
    tts: TextToSpeechProvider
    telephony: TelephonyProvider
    stt_mode: str
    llm_mode: str
    tts_mode: str
    telephony_mode: str


def build_provider_bundle(settings: Settings) -> ProviderBundle:
    stt_mode = (
        settings.cosmivo_stt_provider
        if (
            (settings.cosmivo_stt_provider == "sarvam" and settings.sarvam_api_key)
            or (settings.cosmivo_stt_provider == "deepgram" and settings.deepgram_api_key)
        )
        else "mock"
    )
    llm_mode = (
        settings.cosmivo_llm_provider
        if (
            (settings.cosmivo_llm_provider == "gemini" and settings.gemini_api_key)
            or (settings.cosmivo_llm_provider == "openai" and settings.openai_api_key)
        )
        else "mock"
    )
    tts_mode = (
        settings.cosmivo_tts_provider
        if (settings.cosmivo_tts_provider == "sarvam" and settings.sarvam_api_key)
        else "mock"
    )

    stt: SpeechToTextProvider = (
        SarvamSTTAdapter(api_key=settings.sarvam_api_key)
        if stt_mode == "sarvam" and settings.cosmivo_env not in {"test"}
        else DevMockSTTAdapter()
    )
    llm: LLMProvider = (
        OpenAICompatibleLLMAdapter(
            provider=llm_mode,
            api_key=settings.openai_api_key if llm_mode == "openai" else settings.gemini_api_key,
        )
        if llm_mode in {"openai", "gemini"} and settings.cosmivo_env not in {"test"}
        else DevGroundedLLMAdapter()
    )
    tts: TextToSpeechProvider = (
        SarvamTTSAdapter(api_key=settings.sarvam_api_key)
        if tts_mode == "sarvam" and settings.cosmivo_env not in {"test"}
        else DevMockTTSAdapter()
    )

    if settings.cosmivo_telephony_provider == "exotel":
        telephony: TelephonyProvider = LiveExotelGuardAdapter(
            allow_live_pstn=settings.cosmivo_allow_live_pstn,
            account_sid=settings.exotel_account_sid,
            api_key=settings.exotel_api_key,
            api_token=settings.exotel_api_token,
            webhook_secret=settings.exotel_webhook_secret,
        )
        telephony_mode = "exotel"
    else:
        telephony = DevSandboxTelephonyAdapter(
            webhook_secret=settings.exotel_webhook_secret or "sandbox-telephony-secret"
        )
        telephony_mode = settings.cosmivo_telephony_provider

    return ProviderBundle(
        stt=stt,
        llm=llm,
        tts=tts,
        telephony=telephony,
        stt_mode=stt_mode,
        llm_mode=llm_mode,
        tts_mode=tts_mode,
        telephony_mode=telephony_mode,
    )
