from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
API_ROOT = REPO_ROOT / "apps" / "api"
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

os.environ.setdefault("COSMIVO_ENV", "test")
os.environ.setdefault("COSMIVO_JWT_SECRET", "test-secret-key-at-least-32-characters-long-1234")
os.environ.setdefault("COSMIVO_PLATFORM_ADMIN_EMAILS", "admin@cosmivo.local")

from app.core.config import get_settings  # noqa: E402
from app.core.security import rate_limiter  # noqa: E402
from app.db.session import init_db, reconfigure_database  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "cosmivo_test.db"
    os.environ["COSMIVO_DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    get_settings.cache_clear()
    rate_limiter.reset()
    reconfigure_database(os.environ["COSMIVO_DATABASE_URL"])
    init_db()
    app = create_app()
    with TestClient(app) as test_client:
        yield test_client


def signup_and_create_workspace(
    client: TestClient,
    email: str,
    workspace_name: str,
    password: str = "CosmivoSecure123!",
) -> tuple[str, str, str]:
    """Helper returning (access_token, tenant_id, user_id)."""
    res = client.post(
        "/v1/auth/signup",
        json={"email": email, "password": password, "full_name": email.split("@")[0]},
    )
    assert res.status_code == 201, res.text
    payload = res.json()
    token = payload["access_token"]
    user_id = payload["user"]["id"]
    verify_token = payload["dev_verification_token"]

    vres = client.post("/v1/auth/verify-email", json={"email": email, "token": verify_token})
    assert vres.status_code == 200, vres.text

    wres = client.post(
        "/v1/workspaces",
        json={"name": workspace_name, "timezone": "Asia/Kolkata"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert wres.status_code == 201, wres.text
    return token, wres.json()["id"], user_id
