from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import signup_and_create_workspace


def test_unverified_user_cannot_create_workspace(client: TestClient) -> None:
    res = client.post(
        "/v1/auth/signup",
        json={"email": "founder@acme.in", "password": "StrongPassword99!", "full_name": "Founder"},
    )
    assert res.status_code == 201
    token = res.json()["access_token"]

    wres = client.post(
        "/v1/workspaces",
        json={"name": "Acme Solar"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert wres.status_code == 403
    assert wres.json()["code"] == "EMAIL_NOT_VERIFIED"


def test_verified_user_creates_workspace_and_cannot_read_other_tenant(client: TestClient) -> None:
    token_a, tenant_a, _ = signup_and_create_workspace(client, "alice@alpha.in", "Alpha Corp")
    token_b, tenant_b, _ = signup_and_create_workspace(client, "bob@beta.in", "Beta Corp")

    # Alice can inspect her own workspace
    res_a = client.get(
        "/v1/workspaces/current",
        headers={"Authorization": f"Bearer {token_a}", "X-Workspace-Id": tenant_a},
    )
    assert res_a.status_code == 200
    assert res_a.json()["name"] == "Alpha Corp"

    # Alice attempting to spoof Bob's X-Workspace-Id is rejected with 404
    spoof = client.get(
        "/v1/workspaces/current",
        headers={"Authorization": f"Bearer {token_a}", "X-Workspace-Id": tenant_b},
    )
    assert spoof.status_code == 404
    assert spoof.json()["code"] == "WORKSPACE_NOT_FOUND"

    # Bob's workspace list only includes Beta Corp
    list_b = client.get("/v1/workspaces", headers={"Authorization": f"Bearer {token_b}"})
    assert list_b.status_code == 200
    assert [w["id"] for w in list_b.json()["items"]] == [tenant_b]
