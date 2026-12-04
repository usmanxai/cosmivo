from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
API_ROOT = REPO_ROOT / "apps" / "api"
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

TEST_SUPABASE_JWT_SECRET = "test-supabase-jwt-secret-at-least-32-chars-long"
os.environ["COSMIVO_ENV"] = "test"
os.environ["COSMIVO_AUTH_MODE"] = "supabase"
os.environ["COSMIVO_STORAGE_MODE"] = "local"
os.environ["SUPABASE_JWT_SECRET"] = TEST_SUPABASE_JWT_SECRET
os.environ.setdefault("COSMIVO_JWT_SECRET", "test-secret-key-at-least-32-characters-long-1234")
os.environ.setdefault("COSMIVO_PLATFORM_ADMIN_EMAILS", "admin@cosmivo.local")

from app.core.config import get_settings  # noqa: E402
from app.core.security import rate_limiter  # noqa: E402
from app.db.session import init_db, reconfigure_database  # noqa: E402
from app.main import create_app  # noqa: E402


def mint_supabase_jwt(
    *,
    user_id: str | None = None,
    email: str,
    full_name: str = "",
    email_verified: bool = True,
    secret: str = TEST_SUPABASE_JWT_SECRET,
    aud: str = "authenticated",
    ttl_seconds: int = 3600,
    aal: str = "aal1",
) -> tuple[str, str]:
    uid = user_id or str(uuid4())
    now = int(time.time())
    payload = {
        "sub": uid,
        "email": email.strip().lower(),
        "aud": aud,
        "role": "authenticated",
        "aal": aal,
        "email_verified": email_verified,
        "user_metadata": {
            "full_name": full_name or email.split("@")[0],
            "email_verified": email_verified,
        },
        "iat": now,
        "exp": now + ttl_seconds,
    }
    token = jwt.encode(payload, secret, algorithm="HS256")
    return token, uid


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "cosmivo_test.db"
    os.environ["COSMIVO_ENV"] = "test"
    os.environ["COSMIVO_DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    os.environ["COSMIVO_AUTH_MODE"] = "supabase"
    os.environ["COSMIVO_STORAGE_MODE"] = "local"
    os.environ["SUPABASE_JWT_SECRET"] = TEST_SUPABASE_JWT_SECRET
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
    """Simulate Supabase Auth verified user JWT and create a workspace (returns token, workspace_id, user_id)."""
    _ = password
    token, user_id = mint_supabase_jwt(
        email=email,
        full_name=email.split("@")[0],
        email_verified=True,
    )
    wres = client.post(
        "/v1/workspaces",
        json={"name": workspace_name, "timezone": "Asia/Kolkata"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert wres.status_code == 201, wres.text
    return token, wres.json()["id"], user_id
