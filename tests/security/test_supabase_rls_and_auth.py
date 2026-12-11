from __future__ import annotations

from pathlib import Path

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.core.errors import CosmivoError
from app.core.supabase import verify_supabase_access_token
from app.db.session import _normalize_database_url
from app.main import create_app
from app.services.storage import sign_private_object_url, store_private_object
from tests.conftest import (
    TEST_SUPABASE_JWT_SECRET,
    mint_supabase_jwt,
    signup_and_create_workspace,
)


def test_supabase_auth_jwt_rejected_when_forged_expired_or_bad_audience(client: TestClient) -> None:
    forged, _ = mint_supabase_jwt(email="attacker@evil.in", secret="wrong-secret-key-at-least-32-chars")
    assert client.get("/v1/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401

    expired, _ = mint_supabase_jwt(email="expired@user.in", ttl_seconds=-10)
    res_exp = client.get("/v1/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert res_exp.status_code == 401
    assert res_exp.json()["code"] == "TOKEN_EXPIRED"

    wrong_aud, _ = mint_supabase_jwt(email="badaud@user.in", aud="anon")
    assert client.get("/v1/auth/me", headers={"Authorization": f"Bearer {wrong_aud}"}).status_code == 401


def test_production_config_requires_supabase_auth_and_forbids_dev_stub() -> None:
    with pytest.raises(ValueError):
        Settings(
            cosmivo_env="production",
            cosmivo_auth_mode="dev_stub",
            cosmivo_jwt_secret="x" * 40,
        )

    with pytest.raises(ValueError):
        Settings(
            cosmivo_env="production",
            cosmivo_auth_mode="supabase",
            supabase_url="",
            supabase_anon_key="",
            cosmivo_jwt_secret="x" * 40,
        )

    valid_prod = Settings(
        cosmivo_env="production",
        cosmivo_auth_mode="supabase",
        supabase_url="https://demo.supabase.co",
        supabase_anon_key="anon-public-key",
        cosmivo_jwt_secret="x" * 40,
    )
    assert valid_prod.cosmivo_auth_mode == "supabase"


def test_cross_workspace_api_v1_agent_access_and_storage_denied(client: TestClient) -> None:
    tok_a, ws_a, _ = signup_and_create_workspace(client, "ws_a@cosmivo.in", "Workspace A")
    tok_b, ws_b, _ = signup_and_create_workspace(client, "ws_b@cosmivo.in", "Workspace B")

    headers_a = {"Authorization": f"Bearer {tok_a}", "X-Workspace-Id": ws_a}
    headers_b = {"Authorization": f"Bearer {tok_b}", "X-Workspace-Id": ws_b}

    ag_b = client.post(
        "/api/v1/agents",
        json={
            "name": "Workspace B Secret Agent",
            "purpose": "Internal qualification",
            "greeting": "Hello from B",
            "objective": "Qualify",
            "system_prompt": "Confidential B instructions.",
            "locale": "en-IN",
            "voice_id": "sarvam-meera-en",
        },
        headers=headers_b,
    )
    assert ag_b.status_code == 201
    ws_b_agent_id = ag_b.json()["id"]

    # Explicit Section 7 scenario: Workspace A requests /api/v1/agents/{workspace_b_agent_id}
    denied = client.get(f"/api/v1/agents/{ws_b_agent_id}", headers=headers_a)
    assert denied.status_code == 404

    # Spoofing X-Workspace-Id header to Workspace B with Workspace A token is also denied
    spoof_ws = client.get(
        f"/api/v1/agents/{ws_b_agent_id}",
        headers={"Authorization": f"Bearer {tok_a}", "X-Workspace-Id": ws_b},
    )
    assert spoof_ws.status_code == 404

    # Private Storage workspace prefix enforcement
    settings = get_settings()
    bucket, obj_path = store_private_object(
        settings=settings,
        bucket="cosmivo-knowledge",
        workspace_id=ws_b,
        resource_id="src_123",
        filename="secret.txt",
        content=b"Workspace B private knowledge text",
        content_type="text/plain",
    )
    with pytest.raises(CosmivoError) as exc:
        sign_private_object_url(
            settings=settings,
            bucket=bucket,
            workspace_id=ws_a,
            object_path=obj_path,
        )
    assert exc.value.code == "STORAGE_TENANT_VIOLATION"


def test_supabase_migrations_enforce_rls_and_exclude_passwords() -> None:
    repo = Path(__file__).resolve().parents[2]
    core_sql = (repo / "supabase/migrations/0001_init_cosmivo_core.sql").read_text(encoding="utf-8")
    rls_sql = (repo / "supabase/migrations/0002_rls_and_security.sql").read_text(encoding="utf-8")
    storage_sql = (repo / "supabase/migrations/0003_storage_and_realtime.sql").read_text(encoding="utf-8")

    # Section 6: NO password storage in public tables
    assert "password_hash" not in core_sql.lower()
    assert "auth.users" in core_sql
    assert "public.profiles" in core_sql
    assert "public.workspace_members" in core_sql

    # Section 7: Reusable RLS auth helper and RLS enabled across all tenant-owned tables
    assert "auth.uid()" in rls_sql
    assert "public.cosmivo_is_workspace_member" in rls_sql
    for table in (
        "profiles",
        "workspaces",
        "workspace_members",
        "agents",
        "agent_versions",
        "knowledge_sources",
        "knowledge_chunks",
        "agent_knowledge_sources",
        "contacts",
        "contact_consents",
        "suppression_entries",
        "calls",
        "call_events",
        "call_messages",
        "call_transcripts",
        "call_outcomes",
        "voice_sessions",
        "lead_events",
        "campaigns",
        "campaign_contacts",
        "imports",
        "wallets",
        "wallet_ledger",
        "credit_reservations",
        "usage_records",
        "rate_snapshots",
        "jobs",
        "outbox_events",
        "webhook_deliveries",
        "audit_logs",
    ):
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;" in rls_sql

    # Storage buckets private & workspace-prefixed
    assert "cosmivo-recordings" in storage_sql
    assert "supabase_realtime" in storage_sql
    demo_sql = (repo / "supabase/migrations/0004_demo_requests.sql").read_text(encoding="utf-8")
    assert "ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;" in demo_sql
    assert TEST_SUPABASE_JWT_SECRET != ""


def test_auth_config_exposes_only_public_anon_key() -> None:
    app = create_app()
    try:
        app.dependency_overrides[get_settings] = lambda: Settings(
            cosmivo_env="test",
            cosmivo_auth_mode="supabase",
            supabase_url="https://demo.supabase.co",
            supabase_anon_key="sb_publishable_demo_key",
            supabase_service_role_key="sb_secret_do_not_leak",
            cosmivo_jwt_secret="x" * 40,
        )
        with TestClient(app) as tc:
            res = tc.get("/v1/auth/config")
            assert res.status_code == 200
            body = res.json()
            assert body["supabase_configured"] is True
            assert body["supabase_url"] == "https://demo.supabase.co"
            assert body["supabase_anon_key"] == "sb_publishable_demo_key"
            assert "sb_secret_do_not_leak" not in res.text

        app.dependency_overrides[get_settings] = lambda: Settings(
            cosmivo_env="test",
            cosmivo_auth_mode="supabase",
            supabase_url="https://demo.supabase.co",
            supabase_anon_key="sb_secret_misplaced",
            cosmivo_jwt_secret="x" * 40,
        )
        with TestClient(app) as tc:
            res = tc.get("/v1/auth/config")
            assert res.status_code == 200
            body = res.json()
            assert body["supabase_configured"] is False
            assert body["supabase_url"] == ""
            assert body["supabase_anon_key"] == ""
    finally:
        app.dependency_overrides.clear()


def test_normalize_database_url_for_supabase_psycopg_and_vercel(monkeypatch: pytest.MonkeyPatch) -> None:
    assert (
        _normalize_database_url("postgres://user:pass@host:6543/postgres")
        == "postgresql+psycopg://user:pass@host:6543/postgres"
    )
    assert (
        _normalize_database_url("postgresql://user:pass@host:5432/postgres")
        == "postgresql+psycopg://user:pass@host:5432/postgres"
    )
    monkeypatch.setenv("VERCEL", "1")
    assert _normalize_database_url("sqlite:///./.data/cosmivo_dev.db") == "sqlite:////tmp/cosmivo_dev.db"
    assert _normalize_database_url("sqlite:////tmp/custom.db") == "sqlite:////tmp/custom.db"


def test_sync_profile_relinks_verified_email_without_500_and_blocks_unverified(client: TestClient) -> None:
    tok_old, ws_id, _ = signup_and_create_workspace(client, "relink@cosmivo.in", "Relink Corp")

    me_old = client.get("/v1/auth/me", headers={"Authorization": f"Bearer {tok_old}"})
    assert me_old.status_code == 200

    # Unverified token claiming an existing email under a new sub is rejected cleanly (409, never 500)
    tok_unverified, _ = mint_supabase_jwt(email="relink@cosmivo.in", email_verified=False)
    blocked = client.get("/v1/auth/me", headers={"Authorization": f"Bearer {tok_unverified}"})
    assert blocked.status_code == 409

    # Verified token with a rotated Supabase user UUID re-links cleanly without losing workspace access
    tok_new, new_uid = mint_supabase_jwt(email="relink@cosmivo.in", full_name="Relinked User", email_verified=True)
    me_new = client.get("/v1/auth/me", headers={"Authorization": f"Bearer {tok_new}"})
    assert me_new.status_code == 200
    assert me_new.json()["user"]["id"] == new_uid
    assert [w["id"] for w in me_new.json()["workspaces"]] == [ws_id]


def test_verify_supabase_token_handles_jwks_and_network_errors_without_500(monkeypatch: pytest.MonkeyPatch) -> None:
    token = jwt.encode(
        {"sub": "u1", "email": "u1@cosmivo.in", "aud": "authenticated", "exp": 9999999999},
        "ignored-secret-key-at-least-32-chars",
        algorithm="HS256",
    )
    # Replace header alg with ES256 by minting fake unverified token structure for JWKS path
    es_token = jwt.encode(
        {"sub": "u1", "email": "u1@cosmivo.in", "aud": "authenticated", "exp": 9999999999},
        "dummy-hs-secret-key-at-least-32-chars",
        algorithm="HS256",
    )
    _ = token
    header_b64, body_b64, sig_b64 = es_token.split(".")
    import base64
    import json

    fake_hdr = base64.urlsafe_b64encode(json.dumps({"alg": "ES256", "kid": "missing"}).encode()).rstrip(b"=").decode()
    fake_es_token = f"{fake_hdr}.{body_b64}.{sig_b64}"

    class FailingJwkClient:
        def get_signing_key_from_jwt(self, _tok: str) -> object:
            raise jwt.exceptions.PyJWKClientConnectionError("network down")

    monkeypatch.setattr("app.core.supabase._get_jwks_client", lambda _url: FailingJwkClient())

    def failing_get(*_args: object, **_kwargs: object) -> object:
        raise httpx.ConnectError("supabase unreachable")

    monkeypatch.setattr(httpx, "get", failing_get)

    cfg = Settings(
        cosmivo_env="test",
        cosmivo_auth_mode="supabase",
        supabase_url="https://demo.supabase.co",
        supabase_anon_key="sb_publishable_demo",
        cosmivo_jwt_secret="x" * 40,
    )
    with pytest.raises(CosmivoError) as exc:
        verify_supabase_access_token(fake_es_token, cfg)
    assert exc.value.status_code == 502
    assert exc.value.code == "SUPABASE_UNREACHABLE"
