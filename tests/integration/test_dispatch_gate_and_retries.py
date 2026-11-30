from __future__ import annotations

from datetime import UTC, datetime

from fastapi.testclient import TestClient

import app.db.session as db_session
from app.db.models import Call, Campaign, CampaignContact, Contact
from app.services.dispatch_gate import is_within_calling_window
from tests.conftest import signup_and_create_workspace
from workers.dispatch.worker import schedule_campaign_retry_if_eligible


def test_calling_window_ist_boundaries() -> None:
    # 10:00 IST = 04:30 UTC -> allowed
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
    # 22:00 IST = 16:30 UTC -> blocked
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


def test_mandatory_dispatch_gate_and_tenant_suspension(client: TestClient) -> None:
    tok, ws, _ = signup_and_create_workspace(client, "gate@solar.in", "Gate Corp")
    headers = {"Authorization": f"Bearer {tok}", "X-Workspace-Id": ws}
    admin_tok = client.post(
        "/v1/auth/signup",
        json={"email": "admin@cosmivo.local", "password": "AdminPassword123!", "full_name": "Admin"},
    ).json()["access_token"]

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

    # 1. Missing consent blocks call (403 CONSENT_MISSING_OR_REVOKED)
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

    # 2. Add consent, but zero credits -> 402 INSUFFICIENT_CREDITS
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

    # 3. Grant credits, then suspend tenant -> 403 TENANT_SUSPENDED
    client.post(
        f"/v1/admin/tenants/{ws}/wallet-adjustments",
        json={"amount_paise": 5000, "reference": "Pilot grant"},
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    client.post(
        f"/v1/admin/tenants/{ws}/suspend",
        json={"reason": "Abuse check"},
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    res_suspended = client.post(
        "/v1/calls",
        json={"agent_id": ag["id"], "contact_id": ct["id"], "bypass_window_for_test": True},
        headers=headers,
    )
    assert res_suspended.status_code == 403
    assert res_suspended.json()["code"] == "TENANT_SUSPENDED"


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
        contact = Contact(tenant_id=ws, phone_e164="+919877766655", name="Retry Lead")
        db.add(contact)
        db.flush()
        cc = CampaignContact(tenant_id=ws, campaign_id=campaign.id, contact_id=contact.id, state="dialing", attempts=1)
        db.add(cc)
        db.flush()

        # Busy call -> retry allowed
        busy_call = Call(
            tenant_id=ws,
            contact_id=contact.id,
            agent_version_id=pub["id"],
            campaign_id=campaign.id,
            direction="outbound",
            status="busy",
        )
        db.add(busy_call)
        db.flush()
        assert schedule_campaign_retry_if_eligible(db, call=busy_call) is True

        # Completed call -> never retried
        done_call = Call(
            tenant_id=ws,
            contact_id=contact.id,
            agent_version_id=pub["id"],
            campaign_id=campaign.id,
            direction="outbound",
            status="completed",
        )
        db.add(done_call)
        db.flush()
        assert schedule_campaign_retry_if_eligible(db, call=done_call) is False

        # Suppressed contact -> never retried even if busy
        cc.state = "suppressed"
        assert schedule_campaign_retry_if_eligible(db, call=busy_call) is False
        db.commit()
