from __future__ import annotations

import hashlib
import hmac
import json
import time

from fastapi.testclient import TestClient

import app.db.session as db_session
from app.core.config import get_settings
from app.db.models import CreditReservation, LeadEvent, OutboxEvent, UsageRecord
from tests.conftest import mint_supabase_jwt, signup_and_create_workspace
from workers.dispatcher.worker import claim_next_job, process_dispatch_job
from workers.postprocess.worker import process_postprocess_job
from workers.webhooks.worker import process_pending_outbox_events


def _create_admin_token() -> str:
    token, _ = mint_supabase_jwt(
        email="admin@cosmivo.local",
        full_name="Admin",
        email_verified=True,
        aal="aal2",
    )
    return token


def _create_and_publish_agent(
    client: TestClient, headers: dict[str, str], knowledge_ids: list[str] | None = None
) -> tuple[str, str]:
    bad = client.post(
        "/v1/agents",
        json={
            "name": "Bad Agent",
            "purpose": "Test",
            "greeting": "Hello",
            "objective": "Qualify",
            "system_prompt": "Assist the caller cleanly and politely.",
            "locale": "hi-IN",
            "voice_id": "sarvam-meera-en",
        },
        headers=headers,
    )
    assert bad.status_code == 422
    assert bad.json()["code"] == "UNSUPPORTED_VOICE_LANGUAGE_PAIR"

    ag = client.post(
        "/v1/agents",
        json={
            "name": "Priya Solar Agent",
            "purpose": "Qualify consented solar leads",
            "greeting": "Hello! I am calling regarding your solar inquiry.",
            "objective": "Confirm interest and budget",
            "system_prompt": "Answer using verified solar knowledge only.",
            "locale": "en-IN",
            "voice_id": "sarvam-meera-en",
            "knowledge_source_ids": knowledge_ids or [],
            "extraction_schema": [
                {"name": "customer_name", "type": "string", "required": True},
                {"name": "interested", "type": "boolean", "required": True},
                {"name": "budget", "type": "number", "required": False},
            ],
            "max_duration_seconds": 120,
        },
        headers=headers,
    )
    assert ag.status_code == 201
    agent_id = ag.json()["id"]

    pub = client.post(f"/v1/agents/{agent_id}/publish", headers=headers)
    assert pub.status_code == 201
    v1_id = pub.json()["id"]

    client.patch(
        f"/v1/agents/{agent_id}",
        json={"greeting": "Updated v2 greeting draft"},
        headers=headers,
    )
    fetched = client.get(f"/v1/agents/{agent_id}", headers=headers).json()
    assert fetched["published_version"]["config"]["greeting"] == "Hello! I am calling regarding your solar inquiry."

    pub2 = client.post(f"/v1/agents/{agent_id}/publish", headers=headers)
    assert pub2.json()["version"] == 2
    rb = client.post(f"/v1/agents/{agent_id}/rollback", json={"version_id": v1_id}, headers=headers)
    assert rb.status_code == 201
    assert rb.json()["version"] == 3
    assert rb.json()["config"]["greeting"] == "Hello! I am calling regarding your solar inquiry."
    return agent_id, rb.json()["id"]


def test_browser_voice_test_e2e_isolated_from_pstn_and_wallet(client: TestClient) -> None:
    tok, ws, _ = signup_and_create_workspace(client, "pilot@solar.in", "Solar Pilot")
    headers = {"Authorization": f"Bearer {tok}", "X-Workspace-Id": ws}

    ks = client.post(
        "/v1/knowledge-sources",
        json={
            "title": "Solar 3kW Package",
            "content": (
                "Our 3kW rooftop solar package costs INR 1,45,000 before subsidy "
                "and includes a 25-year panel warranty."
            ),
        },
        headers=headers,
    )
    assert ks.status_code == 201
    agent_id, _ = _create_and_publish_agent(client, headers, [ks.json()["id"]])

    sess = client.post(f"/v1/agents/{agent_id}/test-sessions", json={}, headers=headers)
    assert sess.status_code == 201
    sdata = sess.json()
    assert sdata["pstn_isolated"] is True

    with client.websocket_connect(f"{sdata['ws_path']}?token={sdata['media_token']}") as ws_conn:
        ready = ws_conn.receive_json()
        assert ready["type"] == "session_ready"
        assert ready["pstn_isolated"] is True
        opening = ws_conn.receive_json()
        assert opening["speaker"] == "agent"

        ws_conn.send_json({"type": "caller_text", "text": "What does the 3kW solar package cost?"})
        assert ws_conn.receive_json()["type"] == "status"
        caller_t = ws_conn.receive_json()
        assert caller_t["speaker"] == "caller"
        agent_t = ws_conn.receive_json()
        assert "1,45,000" in agent_t["text"]
        turn_done = ws_conn.receive_json()
        assert turn_done["type"] == "agent_turn_complete"
        assert turn_done["audio_b64"] is not None
        assert turn_done["metrics"]["end_of_turn_to_first_audio_ms"] >= 0

        ws_conn.send_json(
            {
                "type": "caller_text",
                "text": "My name is Kiran, yes I am interested and my budget is 150000",
            }
        )
        assert ws_conn.receive_json()["type"] == "status"
        _ = ws_conn.receive_json()
        _ = ws_conn.receive_json()
        _ = ws_conn.receive_json()

        ws_conn.send_json({"type": "end_session"})
        ended = ws_conn.receive_json()
        assert ended["type"] == "session_ended"
        assert ended["disposition"] == "qualified"
        assert ended["extraction"]["customer_name"] == "Kiran"
        assert ended["extraction"]["interested"] is True
        assert ended["extraction"]["budget"] == 150000
        assert ended["review_required"] is False

    wallet = client.get("/v1/wallet", headers=headers).json()
    assert wallet["available_paise"] == 0
    assert wallet["reserved_paise"] == 0

    call_detail = client.get(f"/v1/calls/{sdata['call_id']}", headers=headers).json()
    assert call_detail["direction"] == "browser_test"
    assert call_detail["charge_paise"] == 0
    assert len(call_detail["messages"]) >= 3


async def test_instant_lead_idempotency_dispatch_settlement_and_replay(client: TestClient) -> None:
    tok, ws, _ = signup_and_create_workspace(client, "crm@solar.in", "CRM Workspace")
    headers = {"Authorization": f"Bearer {tok}", "X-Workspace-Id": ws}
    admin_tok = _create_admin_token()

    grant = client.post(
        f"/v1/admin/workspaces/{ws}/wallet-adjustments",
        json={"amount_paise": 2000, "reference": "Pilot manual credit"},
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert grant.status_code == 201

    key_res = client.post(
        "/v1/settings/api-keys",
        json={"name": "CRM Webhook Key", "scopes": ["leads:write"]},
        headers=headers,
    )
    assert key_res.status_code == 201
    api_key = key_res.json()["secret"]

    agent_id, _ = _create_and_publish_agent(client, headers)

    lead_payload = {
        "external_event_id": "crm-event-123",
        "phone_e164": "+919876543210",
        "agent_id": agent_id,
        "consent_reference": "webform_consent_ref_1",
        "name": "Meena Iyer",
        "fields": {"city": "Bengaluru"},
    }
    res1 = client.post(
        "/v1/leads/instant",
        json=lead_payload,
        headers={"X-Api-Key": api_key, "Idempotency-Key": "idem-123"},
    )
    assert res1.status_code == 202
    job_id = res1.json()["job_id"]

    res2 = client.post(
        "/v1/leads/instant",
        json=lead_payload,
        headers={"X-Api-Key": api_key, "Idempotency-Key": "idem-123"},
    )
    assert res2.status_code == 202
    assert res2.json()["job_id"] == job_id

    res_conflict = client.post(
        "/v1/leads/instant",
        json={**lead_payload, "phone_e164": "+919999988888"},
        headers={"X-Api-Key": api_key, "Idempotency-Key": "idem-123"},
    )
    assert res_conflict.status_code == 409
    assert res_conflict.json()["code"] == "IDEMPOTENCY_CONFLICT"

    settings = get_settings()
    with db_session.SessionLocal() as db:
        job = claim_next_job(db, kinds=["dispatch_instant_lead"])
        assert job is not None
        dispatch_result = await process_dispatch_job(
            db, job=job, settings=settings, bypass_window_check=True
        )
        assert dispatch_result["status"] == "dialing"
        call_id = dispatch_result["call_id"]
        provider_call_id = dispatch_result["provider_call_id"]

        res_rec = db.query(CreditReservation).filter_by(call_id=call_id).one()
        assert res_rec.reserved_paise == 1000
        assert res_rec.status == "reserved"
        lead_rec = db.query(LeadEvent).filter_by(external_event_id="crm-event-123").one()
        assert lead_rec.status == "dispatched"

    w_mid = client.get("/v1/wallet", headers=headers).json()
    assert w_mid["reserved_paise"] == 1000
    assert w_mid["available_paise"] == 1000

    wh_payload = json.dumps(
        {
            "event_id": "evt_complete_1",
            "provider_call_id": provider_call_id,
            "status": "completed",
            "connected_seconds": 30,
        }
    ).encode()
    ts = str(int(time.time()))
    secret = settings.exotel_webhook_secret or "sandbox-telephony-secret"
    sig = hmac.new(secret.encode(), f"{ts}.".encode() + wh_payload, hashlib.sha256).hexdigest()

    wh_res = client.post(
        "/v1/webhooks/telephony/sandbox",
        content=wh_payload,
        headers={
            "Content-Type": "application/json",
            "X-Cosmivo-Timestamp": ts,
            "X-Cosmivo-Signature": sig,
        },
    )
    assert wh_res.status_code == 200
    assert wh_res.json()["status"] == "completed"

    wh_dup = client.post(
        "/v1/webhooks/telephony/sandbox",
        content=wh_payload,
        headers={
            "Content-Type": "application/json",
            "X-Cosmivo-Timestamp": ts,
            "X-Cosmivo-Signature": sig,
        },
    )
    assert wh_dup.status_code == 200
    assert wh_dup.json()["duplicate"] is True

    with db_session.SessionLocal() as db:
        pjob = claim_next_job(db, kinds=["postprocess_call"])
        assert pjob is not None
        process_postprocess_job(db, job=pjob)
        outbox_count = await process_pending_outbox_events(db)
        assert outbox_count == 1
        outbox_row = db.query(OutboxEvent).filter_by(aggregate_id=call_id).one()
        assert outbox_row.status == "dispatched"
        usage_row = db.query(UsageRecord).filter_by(call_id=call_id).one()
        assert usage_row.amount_paise == 250
        assert usage_row.billable_seconds == 30

    w_final = client.get("/v1/wallet", headers=headers).json()
    assert w_final["available_paise"] == 1750
    assert w_final["reserved_paise"] == 0

    overview = client.get("/v1/analytics/overview", headers=headers).json()
    assert overview["finalized_spend_paise"] == 250
    assert overview["connected_seconds"] == 30
    assert overview["pstn_calls"] == 1
    assert client.get(f"/v1/calls/{call_id}", headers=headers).json()["charge_paise"] == 250


def test_campaign_csv_suppression_pause_cancel_and_p1_payment_gate(client: TestClient) -> None:
    tok, ws, _ = signup_and_create_workspace(client, "camp@solar.in", "Campaign Co")
    headers = {"Authorization": f"Bearer {tok}", "X-Workspace-Id": ws}
    agent_id, _ = _create_and_publish_agent(client, headers)

    sp = client.post(
        "/v1/suppressions",
        json={"phone_e164": "+919822222222", "reason": "Prior DND request"},
        headers=headers,
    )
    assert sp.status_code == 201

    camp = client.post(
        "/v1/campaigns",
        json={"name": "Pilot Batch", "agent_id": agent_id},
        headers=headers,
    )
    assert camp.status_code == 201
    camp_id = camp.json()["id"]

    csv_body = (
        "phone,name,consent_ref\n"
        "+919811111111,Eligible Lead,ref_1\n"
        "+919822222222,Suppressed Lead,ref_2\n"
        "bad_number,Invalid Row,ref_3\n"
    )
    imp = client.post(
        f"/v1/campaigns/{camp_id}/contacts",
        json={"csv_text": csv_body, "grant_consent_from_csv": True},
        headers=headers,
    )
    assert imp.status_code == 201
    assert imp.json()["added_eligible"] == 1
    assert imp.json()["excluded_suppressed"] == 1
    assert len(imp.json()["invalid_rows"]) == 1
    assert imp.json()["import_id"]

    assert client.post(f"/v1/campaigns/{camp_id}/start", headers=headers).json()["status"] == "running"
    assert client.post(f"/v1/campaigns/{camp_id}/pause", headers=headers).json()["status"] == "paused"
    assert client.post(f"/v1/campaigns/{camp_id}/cancel", headers=headers).json()["status"] == "canceled"

    p1 = client.post("/v1/payments/orders", headers=headers)
    assert p1.status_code == 501
    assert p1.json()["code"] == "P1_FEATURE_UNAVAILABLE"
