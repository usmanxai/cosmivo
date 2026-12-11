from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

import app.db.session as db_session
from app.core.config import Settings, get_settings
from app.db.models import DemoRequest
from tests.conftest import mint_supabase_jwt


def test_public_visitor_can_list_voices_and_preview_without_login(client: TestClient) -> None:
    voices_res = client.get("/v1/public/voices")
    assert voices_res.status_code == 200
    voices = voices_res.json()["items"]
    assert len(voices) == 6
    assert {v["locale"] for v in voices} == {"en-IN", "hi-IN", "te-IN"}

    for locale, voice_id in (
        ("en-IN", "sarvam-meera-en"),
        ("hi-IN", "sarvam-ananya-hi"),
        ("te-IN", "sarvam-kavya-te"),
    ):
        preview = client.post(
            "/v1/public/voice-preview",
            json={
                "locale": locale,
                "voice_id": voice_id,
                "scenario": "lead_qualification",
            },
        )
        assert preview.status_code == 200
        data = preview.json()
        assert data["locale"] == locale
        assert data["script"]["agent_opening"]
        assert data["script"]["agent_reply"]
        assert data["fallback_audio_b64"]

    # Unsupported voice/language combination rejected gracefully
    bad = client.post(
        "/v1/public/voice-preview",
        json={"locale": "te-IN", "voice_id": "sarvam-meera-en", "scenario": "lead_qualification"},
    )
    assert bad.status_code == 422
    assert bad.json()["code"] == "UNSUPPORTED_VOICE_LANGUAGE_PAIR"


def test_public_visitor_can_book_demo_without_login(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "")
    get_settings.cache_clear()
    res = client.post(
        "/v1/public/demo-requests",
        json={
            "full_name": "Aarav Sharma",
            "work_email": "Aarav@Acme.Example",
            "company": "Acme Solar",
            "phone": "+919876543210",
            "preferred_language": "en-IN",
            "use_case": "Automated outbound callbacks",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["status"] == "received"
    assert body["request_id"].startswith("demo_")
    assert body["preferred_language"] == "en-IN"

    with db_session.SessionLocal() as db:
        saved = db.scalar(select(DemoRequest).where(DemoRequest.request_id == body["request_id"]))
        assert saved is not None
        assert saved.full_name == "Aarav Sharma"
        assert saved.work_email == "aarav@acme.example"
        assert saved.company == "Acme Solar"
        assert saved.phone == "+919876543210"
        assert saved.preferred_language == "en-IN"
        assert saved.use_case == "Automated outbound callbacks"

    # Non-admin denied; platform admin can inspect persisted demo requests
    non_admin_tok, _ = mint_supabase_jwt(email="viewer@acme.example", email_verified=True)
    denied = client.get("/v1/admin/demo-requests", headers={"Authorization": f"Bearer {non_admin_tok}"})
    assert denied.status_code == 403

    admin_tok, _ = mint_supabase_jwt(email="admin@cosmivo.local", email_verified=True, aal="aal2")
    admin_res = client.get("/v1/admin/demo-requests", headers={"Authorization": f"Bearer {admin_tok}"})
    assert admin_res.status_code == 200
    items = admin_res.json()["items"]
    assert any(item["request_id"] == body["request_id"] for item in items)

    bad = client.post(
        "/v1/public/demo-requests",
        json={
            "full_name": "Aarav",
            "work_email": "not-an-email",
            "company": "Acme",
            "phone": "+919876543210",
            "preferred_language": "en-IN",
        },
    )
    assert bad.status_code == 422


def test_demo_booking_syncs_to_supabase_rest_when_configured(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: list[dict[str, object]] = []

    class FakeResp:
        status_code = 201

    def fake_post(url: str, *, headers: dict[str, str], json: dict[str, object], timeout: float) -> FakeResp:
        captured.append({"url": url, "headers": headers, "json": json, "timeout": timeout})
        return FakeResp()

    monkeypatch.setattr(httpx, "post", fake_post)
    app = client.app
    app.dependency_overrides[get_settings] = lambda: Settings(  # type: ignore[union-attr]
        cosmivo_env="test",
        cosmivo_auth_mode="supabase",
        supabase_url="https://demo.supabase.co",
        supabase_anon_key="sb_publishable_demo",
        supabase_service_role_key="sb_secret_demo_key",
        cosmivo_jwt_secret="x" * 40,
    )
    try:
        res = client.post(
            "/v1/public/demo-requests",
            json={
                "full_name": "Priya Nair",
                "work_email": "priya@clinic.in",
                "company": "GreenCare Clinic",
                "phone": "+919811122233",
                "preferred_language": "hi-IN",
                "use_case": "Appointment confirmations",
            },
        )
        assert res.status_code == 201
        assert len(captured) == 1
        assert captured[0]["url"] == "https://demo.supabase.co/rest/v1/demo_requests"
        payload = captured[0]["json"]
        assert isinstance(payload, dict)
        assert payload["work_email"] == "priya@clinic.in"
        assert payload["company"] == "GreenCare Clinic"
        assert payload["preferred_language"] == "hi-IN"
    finally:
        app.dependency_overrides.clear()  # type: ignore[union-attr]
