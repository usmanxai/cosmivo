from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import Voice

P0_VOICES: list[dict[str, str | bool]] = [
    {
        "provider": "sarvam",
        "provider_voice_id": "sarvam-meera-en",
        "display_name": "Meera (English - India)",
        "locale": "en-IN",
        "language_label": "English (India)",
        "style": "Warm, clear professional",
        "enabled": True,
    },
    {
        "provider": "sarvam",
        "provider_voice_id": "sarvam-arvind-en",
        "display_name": "Arvind (English - India)",
        "locale": "en-IN",
        "language_label": "English (India)",
        "style": "Calm, authoritative",
        "enabled": True,
    },
    {
        "provider": "sarvam",
        "provider_voice_id": "sarvam-ananya-hi",
        "display_name": "Ananya (Hindi)",
        "locale": "hi-IN",
        "language_label": "Hindi",
        "style": "Conversational polite",
        "enabled": True,
    },
    {
        "provider": "sarvam",
        "provider_voice_id": "sarvam-kabir-hi",
        "display_name": "Kabir (Hindi)",
        "locale": "hi-IN",
        "language_label": "Hindi",
        "style": "Steady consultative",
        "enabled": True,
    },
    {
        "provider": "sarvam",
        "provider_voice_id": "sarvam-kavya-te",
        "display_name": "Kavya (Telugu)",
        "locale": "te-IN",
        "language_label": "Telugu",
        "style": "Natural courteous",
        "enabled": True,
    },
    {
        "provider": "sarvam",
        "provider_voice_id": "sarvam-siddharth-te",
        "display_name": "Siddharth (Telugu)",
        "locale": "te-IN",
        "language_label": "Telugu",
        "style": "Clear structured",
        "enabled": True,
    },
]


def seed_default_voices(db: Session) -> None:
    existing = {
        (v.provider, v.provider_voice_id, v.locale)
        for v in db.scalars(select(Voice)).all()
    }
    created = False
    for row in P0_VOICES:
        key = (str(row["provider"]), str(row["provider_voice_id"]), str(row["locale"]))
        if key not in existing:
            db.add(Voice(**row))
            created = True
    if created:
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
