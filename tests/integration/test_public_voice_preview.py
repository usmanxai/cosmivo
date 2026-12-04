from __future__ import annotations

from fastapi.testclient import TestClient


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


def test_public_visitor_can_book_demo_without_login(client: TestClient) -> None:
    res = client.post(
        "/v1/public/demo-requests",
        json={
            "full_name": "Aarav Sharma",
            "work_email": "aarav@acme.example",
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
