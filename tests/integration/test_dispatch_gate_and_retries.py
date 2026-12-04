from __future__ import annotations

from datetime import UTC, datetime

from fastapi.testclient import TestClient

import app.db.session as db_session
from app.db.models import Call, Campaign, CampaignContact, Contact
from app.services.dispatch_gate import is_within_calling_window
from tests.conftest import mint_supabase_jwt, signup_and_create_workspace
from workers.dispatcher.worker import schedule_campaign_retry_if_eligible


def test_calling_window_ist_boundaries() -> None:
    morning_utc = datetime(2026, 11, 29, 4, 30, tzinfo=UTC)
    assert (
        is_within_calling_window(
            now_utc=morning_utc,
            timezone_name="Asia/Kolkata",
            start_hhmm="09:00",
            end_hhmm="21:00",
        )
        is True
    )
    late_utc = datetime(2026, 11, 29, 16, 30, tzinfo=UTC)
    assert (
        is_within_calling_window(
            now_utc=late_utc,
            timezone_name="Asia/Kolkata",
            start_hhmm="09:00",
            end_hhmm="21:00",
        )
        is False
    )


def test_mandatory_dispatch_gate_and_workspace_suspension(client: TestClient) -> None:
    tok, ws, _ = signup_and_create_workspace(client, "gate@solar.in", "Gate Corp")
    headers = {"Authorization": f"Bearer {tok}", "X-Workspace-Id": ws}
    admin_tok, _ = mint_supabase_jwt(
        email="admin@cosmivo.local",
        full_name="Admin",
        email_verified=True,
        aal="aal2",
    )

    ag = client.post(
        "/v1/agents",
        json={
            "name": "Gate Agent",
            "purpose": "Followup",
            "greeting": "Hello",
            "objective": "Qualify",
            "system_prompt": "Assist callers cleanly.",
            "locale": "en-IN",
            "voice_id": "sarvam-meera-en",
        },
        headers=headers,
    ).json()
    client.post(f"/v1/agents/{ag['id']}/publish", headers=headers)

    ct = client.post(
        "/v1/contacts",
        json={"phone_e164": "+919800000001", "name": "No Consent"},
        headers=headers,
    ).json()
    res_no_consent = client.post(
        "/v1/calls",
        json={"agent_id": ag["id"], "contact_id": ct["id"], "bypass_window_for_test": True},
        headers=headers,
    )
    assert res_no_consent.status_code == 403
    assert res_no_consent.json()["code"] == "CONSENT_MISSING_OR_REVOKED"

    client.post(
        f"/v1/contacts/{ct['id']}/consents",
        json={"purpose": "followup", "status": "granted", "evidence_ref": "form_1"},
        headers=headers,
    )
    res_no_credits = client.post(
        "/v1/calls",
        json={"agent_id": ag["id"], "contact_id": ct["id"], "bypass_window_for_test": True},
        headers=headers,
    )
    assert res_no_credits.status_code == 402
    assert res_no_credits.json()["code"] == "INSUFFICIENT_CREDITS"

    grant_res = client.post(
        f"/v1/admin/workspaces/{ws}/wallet-adjustments",
        json={"amount_paise": 5000, "reference": "Pilot grant"},
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert grant_res.status_code == 201
    susp_res = client.post(
        f"/v1/admin/workspaces/{ws}/suspend",
        json={"reason": "Abuse check"},
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert susp_res.status_code == 200

    res_suspended = client.post(
        "/v1/calls",
        json={"agent_id": ag["id"], "contact_id": ct["id"], "bypass_window_for_test": True},
        headers=headers,
    )
    assert res_suspended.status_code == 403
    assert res_suspended.json()["code"] == "WORKSPACE_SUSPENDED"


def test_retry_policy_only_busy_or_no_answer_and_never_after_opt_out(client: TestClient) -> None:
    tok, ws, _ = signup_and_create_workspace(client, "retry@solar.in", "Retry Co")
    headers = {"Authorization": f"Bearer {tok}", "X-Workspace-Id": ws}
    ag = client.post(
        "/v1/agents",
        json={
            "name": "Retry Agent",
            "purpose": "Followup",
            "greeting": "Hello",
            "objective": "Qualify",
            "system_prompt": "Assist callers.",
            "locale": "en-IN",
            "voice_id": "sarvam-meera-en",
        },
        headers=headers,
    ).json()
    pub = client.post(f"/v1/agents/{ag['id']}/publish", headers=headers).json()
    camp = client.post(
        "/v1/campaigns",
        json={"name": "Retry Test", "agent_id": ag["id"]},
        headers=headers,
    ).json()

    with db_session.SessionLocal() as db:
        campaign = db.get(Campaign, camp["id"])
        assert campaign is not None
        campaign.status = "running"
        contact = Contact(workspace_id=ws, phone_e164="+919877766655", name="Retry Lead")
        db.add(contact)
        db.flush()
        cc = CampaignContact(
            workspace_id=ws,
            campaign_id=campaign.id,
            contact_id=contact.id,
            state="dialing",
            attempts=1,
        )
        db.add(cc)
        db.flush()

        busy_call = Call(
            workspace_id=ws,
            contact_id=contact.id,
            agent_version_id=pub["id"],
            campaign_id=campaign.id,
            direction="outbound",
            status="busy",
        )
        db.add(busy_call)
        db.flush()
        assert schedule_campaign_retry_if_eligible(db, call=busy_call) is True

        done_call = Call(
            workspace_id=ws,
            contact_id=contact.id,
            agent_version_id=pub["id"],
            campaign_id=campaign.id,
            direction="outbound",
            status="completed",
        )
        db.add(done_call)
        db.flush()
        assert schedule_campaign_retry_if_eligible(db, call=done_call) is False

        cc.state = "suppressed"
        assert schedule_campaign_retry_if_eligible(db, call=busy_call) is False
        db.commit()
