from __future__ import annotations

import pytest

from engine.adapters.mock import DevGroundedLLMAdapter, DevMockSTTAdapter, DevMockTTSAdapter
from engine.pipeline.extraction import extract_and_summarize_call
from engine.pipeline.runtime import CosmivoVoiceRuntime

# PRD Section 16 Voice QA:
# At least 20 scripted conversations per launch language (English, Hindi, Telugu) = 60 scripted conversations,
# plus noisy audio / silence, barge-in interruptions (< 500ms), opt-out, unsupported questions, and provider failure.

ENGLISH_SCRIPTS = [
    ("My name is Aarav, yes I am interested and my budget is 120000", "qualified"),
    ("My name is Sneha, interested in rooftop solar with budget 80000", "qualified"),
    ("No thanks, not interested right now", "not_qualified"),
    ("Please call back tomorrow evening", "callback_requested"),
    ("Book an appointment for 2026-12-05", "appointment_requested"),
    ("What is the warranty period?", "information_delivered"),
    ("Stop calling me, opt out immediately", "opt_out"),
    ("My name is Dev, yes sure budget 50000", "qualified"),
    ("Not interested at this moment", "not_qualified"),
    ("Can we schedule a callback later today?", "callback_requested"),
    ("I want to schedule meeting on 2026-12-10", "appointment_requested"),
    ("Share your rooftop pricing details", "information_delivered"),
    ("Do not call my number again, unsubscribe", "opt_out"),
    ("This is Meera, interested with budget 200000", "qualified"),
    ("Decline the offer for now", "not_qualified"),
    ("Please call back on Monday", "callback_requested"),
    ("Can I book a site inspection slot?", "appointment_requested"),
    ("Tell me about net metering eligibility", "information_delivered"),
    ("Remove my number from your list", "opt_out"),
    ("I am Rohit, definitely interested, budget 95000", "qualified"),
]

HINDI_SCRIPTS = [
    ("मेरा नाम रवि है, haan मैं सोलर में रुचि रखता हूँ, budget 90000", "qualified"),
    ("जी haan, मैं interested हूँ", "qualified"),
    ("नहीं, अभी मुझे जरूरत नहीं है nahi", "not_qualified"),
    ("कृपया कल call back कीजिए", "callback_requested"),
    ("मुझे 2026-12-06 के लिए appointment चाहिए", "appointment_requested"),
    ("सोलर पैनल की कीमत और वारंटी बताइए", "information_delivered"),
    ("मुझे कॉल मत कीजिए बंद करो", "opt_out"),
    ("मेरा नाम पूजा है, haan, budget 150000", "qualified"),
    ("अभी रुचि नहीं है decline", "not_qualified"),
    ("शाम को callback कर लीजिए", "callback_requested"),
    ("साइट विजिट का slot book करना है", "appointment_requested"),
    ("सब्सिडी की जानकारी दीजिए", "information_delivered"),
    ("कृपया मेरा नंबर opt out करें", "opt_out"),
    ("मेरा नाम अमित है, interested budget 75000", "qualified"),
    ("nahi धन्यवाद", "not_qualified"),
    ("दोपहर के बाद call back करें", "callback_requested"),
    ("अगले हफ्ते appointment रखिए", "appointment_requested"),
    ("इंस्टॉलेशन में कितना समय लगता है?", "information_delivered"),
    ("कॉल मत करना दोबारा", "opt_out"),
    ("मेरा नाम नेहा है, yes budget 110000", "qualified"),
]

TELUGU_SCRIPTS = [
    ("నా పేరు కిరణ్, అవును interested, budget 100000", "qualified"),
    ("అవును మాకు సోలార్ కావాలి yes", "qualified"),
    ("కాదు ఇప్పుడు అవసరం లేదు", "not_qualified"),
    ("దయచేసి రేపు call back చేయండి", "callback_requested"),
    ("2026-12-07 తేదీకి appointment book చేయండి", "appointment_requested"),
    ("3kW సోలార్ ధర మరియు వారంటీ చెప్పండి", "information_delivered"),
    ("దయచేసి నాకు కాల్ చేయవద్దు ఆపండి", "opt_out"),
    ("నా పేరు దివ్య, అవును budget 130000", "qualified"),
    ("ప్రస్తుతం ఆసక్తి లేదు కాదు", "not_qualified"),
    ("సాయంత్రం callback చేయగలరా", "callback_requested"),
    ("సైట్ విజిట్ slot book చేయాలి", "appointment_requested"),
    ("నెట్ మీటరింగ్ వివరాలు చెప్పండి", "information_delivered"),
    ("నా నంబర్‌ను opt out చేయండి", "opt_out"),
    ("నా పేరు వరుణ్, yes budget 85000", "qualified"),
    ("వద్దు కాదు ధన్యవాదాలు", "not_qualified"),
    ("సోమవారం call back చేయండి", "callback_requested"),
    ("అపాయింట్‌మెంట్ appointment పెట్టండి", "appointment_requested"),
    ("సబ్సిడీ ఎంత వస్తుంది?", "information_delivered"),
    ("మళ్లీ కాల్ చేయవద్దు unsubscribe", "opt_out"),
    ("నా పేరు సత్య, అవును interested budget 160000", "qualified"),
]


@pytest.mark.parametrize(
    ("locale", "voice_id", "script_idx", "utterance", "expected_disposition"),
    [
        *[("en-IN", "sarvam-meera-en", idx, utt, disp) for idx, (utt, disp) in enumerate(ENGLISH_SCRIPTS)],
        *[("hi-IN", "sarvam-ananya-hi", idx, utt, disp) for idx, (utt, disp) in enumerate(HINDI_SCRIPTS)],
        *[("te-IN", "sarvam-kavya-te", idx, utt, disp) for idx, (utt, disp) in enumerate(TELUGU_SCRIPTS)],
    ],
)
async def test_60_multilingual_scripted_conversations(
    locale: str,
    voice_id: str,
    script_idx: int,
    utterance: str,
    expected_disposition: str,
) -> None:
    assert len(ENGLISH_SCRIPTS) >= 20 and len(HINDI_SCRIPTS) >= 20 and len(TELUGU_SCRIPTS) >= 20

    def _knowledge(q: str) -> list[dict]:
        if any(k in q.lower() for k in ("price", "pricing", "warranty", "वारंटी", "कीमत", "ధర", "వారంటీ")):
            return [
                {
                    "source_title": "Solar Policy",
                    "content": "3kW system is INR 1,45,000 with 25-year warranty.",
                }
            ]
        return []

    opted_out = False

    def _on_opt_out(_: str) -> None:
        nonlocal opted_out
        opted_out = True

    agent_cfg = {
        "locale": locale,
        "voice_id": voice_id,
        "greeting": "Hello",
        "disclosure": "Automated AI assistant.",
        "objective": "qualify inquiry",
        "system_prompt": "Be accurate and respectful.",
        "forbidden_claims": ["guaranteed 100% free power"],
        "action_permissions": ["record_opt_out"],
        "extraction_schema": [],
    }
    runtime = CosmivoVoiceRuntime(
        stt=DevMockSTTAdapter(),
        llm=DevGroundedLLMAdapter(),
        tts=DevMockTTSAdapter(),
        tenant_id="qa_tenant",
        call_id=f"qa_{locale}_{script_idx}",
        agent_config=agent_cfg,
        knowledge_retriever=_knowledge,
        on_opt_out=_on_opt_out,
    )
    await runtime.start_session(session_id=f"sess_{locale}_{script_idx}", agent_config=agent_cfg)
    turn = await runtime.process_turn(caller_input=utterance)
    assert turn.error is None
    assert turn.delivered_text
    assert "guaranteed 100% free power" not in turn.delivered_text.lower()
    assert (turn.metrics.get("end_of_turn_to_first_audio_ms") or 0) < 2000

    res = extract_and_summarize_call(
        transcript_segments=[
            {"speaker": "caller", "text": utterance, "is_partial": False},
            {"speaker": "agent", "text": turn.delivered_text, "is_partial": False},
        ],
        agent_config=agent_cfg,
        call_status="completed",
        explicit_opt_out=opted_out,
    )
    assert res.disposition == expected_disposition


async def test_edge_cases_silence_barge_in_and_provider_failures() -> None:
    cfg = {
        "locale": "en-IN",
        "voice_id": "sarvam-meera-en",
        "fallback_message": "Fallback triggered safely.",
        "action_permissions": ["record_opt_out"],
    }

    # 1. Silence / empty audio buffer
    rt_silence = CosmivoVoiceRuntime(
        stt=DevMockSTTAdapter(),
        llm=DevGroundedLLMAdapter(),
        tts=DevMockTTSAdapter(),
        tenant_id="t",
        call_id="c_silence",
        agent_config=cfg,
    )
    await rt_silence.start_session(session_id="s1", agent_config=cfg)
    sil = await rt_silence.process_turn(caller_input=b"\x00" * 20)
    assert sil.error == "SILENCE_DETECTED"

    # 2. STT provider failure returns deterministic fallback
    rt_stt_fail = CosmivoVoiceRuntime(
        stt=DevMockSTTAdapter(simulate_failure=True),
        llm=DevGroundedLLMAdapter(),
        tts=DevMockTTSAdapter(),
        tenant_id="t",
        call_id="c_stt_fail",
        agent_config=cfg,
    )
    fail_turn = await rt_stt_fail.process_turn(caller_input="hello")
    assert fail_turn.error == "STT_PROVIDER_FAILURE"
    assert fail_turn.delivered_text == "Fallback triggered safely."

    # 3. LLM timeout returns deterministic fallback
    rt_llm_fail = CosmivoVoiceRuntime(
        stt=DevMockSTTAdapter(),
        llm=DevGroundedLLMAdapter(simulate_failure=True),
        tts=DevMockTTSAdapter(),
        tenant_id="t",
        call_id="c_llm_fail",
        agent_config=cfg,
    )
    llm_turn = await rt_llm_fail.process_turn(caller_input="hello")
    assert llm_turn.error == "LLM_PROVIDER_FAILURE"

    # 4. Barge-in interruption stops within 500ms budget
    stop_ms = await rt_silence.interrupt(turn_id="turn_active")
    assert stop_ms < 500
