from __future__ import annotations

import base64
import logging
import re
from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import CosmivoError
from app.core.security import rate_limiter
from app.core.supabase import supabase_insert_demo_request
from app.db.models import DemoRequest, Voice
from app.db.session import get_db
from engine.adapters.registry import build_provider_bundle

router = APIRouter(prefix="/public", tags=["Public Preview"])

_SCENARIOS: dict[str, dict[str, dict[str, str]]] = {
    "lead_qualification": {
        "en-IN": {
            "label": "Solar Lead Qualification",
            "agent_opening": (
                "Hello! This is Meera, an AI voice assistant calling on behalf of Cosmic Solar. "
                "You recently requested pricing for a 3 kilowatt rooftop solar system. Do you have a minute?"
            ),
            "caller_sample": "Yes, how much does it cost and what is the warranty?",
            "agent_reply": (
                "Our 3 kilowatt package starts at 1,45,000 rupees before government subsidy, "
                "and includes a 25-year panel performance warranty. Would you like me to schedule a site check?"
            ),
        },
        "hi-IN": {
            "label": "सोलर लीड क्वालिफिकेशन",
            "agent_opening": (
                "नमस्ते! मैं मीरा बोल रही हूँ, कॉस्मिक सोलर की एआई असिस्टेंट। "
                "आपने अभी 3 किलोवाट रूफटॉप सोलर की जानकारी मांगी थी। क्या मैं दो मिनट बात कर सकती हूँ?"
            ),
            "caller_sample": "जी हाँ, इसकी कीमत और वारंटी क्या है?",
            "agent_reply": (
                "हमारा 3 किलोवाट पैकेज सब्सिडी से पहले 1,45,000 रुपये का है "
                "और इसमें 25 साल की वारंटी मिलती है। क्या मैं आपका साइट विजिट बुक कर दूँ?"
            ),
        },
        "te-IN": {
            "label": "సోలార్ లీడ్ క్వాలిఫికేషన్",
            "agent_opening": (
                "నమస్కారం! నేను కావ్యను, కాస్మిక్ సోలార్ తరఫुన మాట్లాడుతున్న ఏఐ అసిస్టెంట్. "
                "మీరు ఇటీవల 3 కిలోవాట్ రూఫ్‌టాప్ సోలార్ వివరాల కోసం అభ్యర్థించారు. ఒక నిమిషం మాట్లాడవచ్చా?"
            ),
            "caller_sample": "అవును, దీని ధర మరియు వారంటీ ఎంత ఉంటుంది?",
            "agent_reply": (
                "మా 3 కిలోవాట్ ప్యాకేజీ సబ్సిడీకి ముందు 1,45,000 రూపాయలు ఉంటుంది "
                "మరియు 25 సంవత్సరాల ప్యానెల్ వారంటీతో వస్తుంది. సైట్ విజిట్ షెడ్యూల్ చేయమంటారా?"
            ),
        },
    },
    "appointment_confirmation": {
        "en-IN": {
            "label": "Clinic Appointment Confirmation",
            "agent_opening": (
                "Hello! This is an automated appointment assistant from GreenCare Clinic. "
                "I am calling to confirm your consultation tomorrow at 11 AM. Does that time still work?"
            ),
            "caller_sample": "Yes, 11 AM works well for me.",
            "agent_reply": (
                "Thank you for confirming. Your 11 AM slot is locked in, and you can reply anytime to reschedule."
            ),
        },
        "hi-IN": {
            "label": "अपॉइंटमेंट कन्फर्मेशन",
            "agent_opening": (
                "नमस्ते! मैं ग्रीनकेयर क्लिनिक की एआई असिस्टेंट हूँ। "
                "कल सुबह 11 बजे के आपके अपॉइंटमेंट की पुष्टि करने के लिए कॉल किया है। क्या यह समय ठीक है?"
            ),
            "caller_sample": "हाँ, सुबह 11 बजे बिल्कुल ठीक है।",
            "agent_reply": "धन्यवाद, आपका कल सुबह 11 बजे का अपॉइंटमेंट कन्फर्म हो गया है।",
        },
        "te-IN": {
            "label": "అపాయింట్‌మెంట్ నిర్ధారణ",
            "agent_opening": (
                "నమస్కారం! నేను గ్రీన్‌కేర్ క్లినిక్ ఏఐ అసిస్టెంట్‌ను. "
                "రేపు ఉదయం 11 గంటలకు ఉన్న మీ అపాయింట్‌మెంట్‌ను నిర్ధారించడానికి కాల్ చేస్తున్నాను. ఆ సమయం మీకు అనుకూలమేనా?"
            ),
            "caller_sample": "అవును, ఉదయం 11 గంటలకు సరిపోతుంది.",
            "agent_reply": "ధన్యవాదాలు, రేపు ఉదయం 11 గంటలకు మీ స్లాట్ నిర్ధారించబడింది.",
        },
    },
}


class PublicVoicePreviewRequest(BaseModel):
    locale: Literal["en-IN", "hi-IN", "te-IN"] = "en-IN"
    voice_id: str = Field(default="sarvam-meera-en", min_length=2, max_length=128)
    scenario: Literal["lead_qualification", "appointment_confirmation"] = "lead_qualification"


class PublicDemoRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    work_email: str = Field(min_length=5, max_length=200)
    company: str = Field(min_length=2, max_length=160)
    phone: str = Field(min_length=7, max_length=32)
    preferred_language: Literal["en-IN", "hi-IN", "te-IN"] = "en-IN"
    use_case: str = Field(default="", max_length=1000)


logger = logging.getLogger("cosmivo.public")


@router.get("/voices")
def list_public_voices(
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"public_voices:{host}", limit=60, window_seconds=60)
    rows = db.scalars(
        select(Voice).where(Voice.enabled.is_(True)).order_by(Voice.locale.asc(), Voice.display_name.asc())
    ).all()
    items = [
        {
            "provider": v.provider,
            "provider_voice_id": v.provider_voice_id,
            "display_name": v.display_name,
            "locale": v.locale,
            "language_label": v.language_label,
            "style": v.style,
        }
        for v in rows
    ]
    return {"items": items, "total": len(items)}


@router.post("/voice-preview")
async def preview_agent_voice(
    body: PublicVoicePreviewRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Public unauthenticated sample voice endpoint for first-page visitors (zero PSTN / zero tenant data)."""
    host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"public_preview:{host}", limit=30, window_seconds=60)

    voice = db.scalar(
        select(Voice).where(
            Voice.provider_voice_id == body.voice_id,
            Voice.locale == body.locale,
            Voice.enabled.is_(True),
        )
    )
    if not voice:
        raise CosmivoError(
            422,
            "UNSUPPORTED_VOICE_LANGUAGE_PAIR",
            f"Voice '{body.voice_id}' is not supported for locale '{body.locale}'",
        )

    scenario_data = _SCENARIOS[body.scenario][body.locale]
    bundle = build_provider_bundle(settings)

    # Generate fallback WAV envelope cleanly via TTS adapter contract
    audio_bytes = bytearray()
    async for chunk in bundle.tts.stream_audio(
        turn_id="public_preview",
        text=scenario_data["agent_opening"],
        voice_id=voice.provider_voice_id,
        locale=voice.locale,
    ):
        audio_bytes.extend(chunk.audio_bytes)

    return {
        "locale": voice.locale,
        "language_label": voice.language_label,
        "voice": {
            "provider_voice_id": voice.provider_voice_id,
            "display_name": voice.display_name,
            "style": voice.style,
        },
        "scenario": body.scenario,
        "scenario_label": scenario_data["label"],
        "script": {
            "agent_opening": scenario_data["agent_opening"],
            "caller_sample": scenario_data["caller_sample"],
            "agent_reply": scenario_data["agent_reply"],
        },
        "tts_mode": bundle.tts_mode,
        "fallback_audio_b64": base64.b64encode(bytes(audio_bytes)).decode("ascii"),
        "fallback_audio_codec": "wav_pcm16",
    }


@router.post("/demo-requests", status_code=201)
def submit_demo_request(
    body: PublicDemoRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Public unauthenticated demo booking submission persisted in DB/Supabase with PII-redacted logging."""
    host = request.client.host if request.client else "unknown"
    rate_limiter.check(f"public_demo:{host}", limit=10, window_seconds=60)

    email = body.work_email.strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[1]:
        raise CosmivoError(
            422,
            "VALIDATION_ERROR",
            "Provide a valid work email address",
            [{"field": "work_email", "message": "Provide a valid work email address"}],
        )

    digits = re.sub(r"\D", "", body.phone)
    if len(digits) < 7 or len(digits) > 15:
        raise CosmivoError(
            422,
            "VALIDATION_ERROR",
            "Provide a valid phone number",
            [{"field": "phone", "message": "Provide a valid 7 to 15 digit phone number"}],
        )

    req_id = f"demo_{uuid4().hex[:12]}"
    submitted_at = datetime.now(UTC)
    clean_name = body.full_name.strip()
    clean_company = body.company.strip()
    clean_phone = body.phone.strip()
    clean_use_case = body.use_case.strip()

    demo = DemoRequest(
        id=str(uuid4()),
        request_id=req_id,
        full_name=clean_name,
        work_email=email,
        company=clean_company,
        phone=clean_phone,
        preferred_language=body.preferred_language,
        use_case=clean_use_case,
        status="received",
        source="website_book_demo",
        created_at=submitted_at,
    )
    db.add(demo)
    db.commit()
    db.refresh(demo)

    is_postgres = bool(db.bind and db.bind.dialect.name == "postgresql")
    supabase_synced = is_postgres
    if not is_postgres and settings.supabase_url and settings.supabase_service_role_key:
        supabase_synced = supabase_insert_demo_request(
            settings=settings,
            record={
                "id": demo.id,
                "request_id": demo.request_id,
                "full_name": demo.full_name,
                "work_email": demo.work_email,
                "company": demo.company,
                "phone": demo.phone,
                "preferred_language": demo.preferred_language,
                "use_case": demo.use_case,
                "status": demo.status,
                "source": demo.source,
                "created_at": submitted_at.isoformat(),
            },
        )
        if not supabase_synced:
            logger.warning("Demo request %s stored locally; Supabase PostgREST sync pending", req_id)

    logger.info(
        "Demo request %s submitted for company=%s language=%s supabase_synced=%s",
        req_id,
        clean_company,
        body.preferred_language,
        supabase_synced,
    )
    return {
        "id": demo.id,
        "request_id": demo.request_id,
        "status": demo.status,
        "preferred_language": demo.preferred_language,
        "submitted_at": submitted_at.isoformat().replace("+00:00", "Z"),
    }
