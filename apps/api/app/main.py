from __future__ import annotations

import inspect
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

# Ensure both `apps/api` (`app.*`) and monorepo root (`engine.*`, `workers.*`, `packages.*`) are importable
_API_ROOT = Path(__file__).resolve().parents[1]
_REPO_ROOT = Path(__file__).resolve().parents[3]
for _path in (str(_API_ROOT), str(_REPO_ROOT)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from app.core.config import get_settings  # noqa: E402
from app.core.errors import register_exception_handlers  # noqa: E402
from app.core.logging import (  # noqa: E402
    call_id_ctx,
    campaign_id_ctx,
    configure_logging,
    request_id_ctx,
    tenant_id_ctx,
)
from app.db.session import init_db  # noqa: E402
from app.routers import (  # noqa: E402
    admin,
    agents,
    auth,
    billing,
    calls,
    campaigns,
    contacts,
    knowledge,
    media,
    public,
    storage,
    voices,
    workspaces,
)
from app.routers import settings as settings_router  # noqa: E402


@asynccontextmanager
async def lifespan(_: FastAPI):
    cfg = get_settings()
    configure_logging(cfg.cosmivo_log_level)
    init_db()
    yield


def _build_api_router() -> APIRouter:
    api_router = APIRouter()
    api_router.include_router(public.router)
    api_router.include_router(auth.router)
    api_router.include_router(workspaces.router)
    api_router.include_router(voices.router)
    api_router.include_router(agents.router)
    api_router.include_router(knowledge.router)
    api_router.include_router(contacts.router)
    api_router.include_router(calls.router)
    api_router.include_router(campaigns.router)
    api_router.include_router(billing.router)
    api_router.include_router(settings_router.router)
    api_router.include_router(admin.router)
    api_router.include_router(media.router)
    api_router.include_router(storage.router)
    return api_router


def create_app() -> FastAPI:
    cfg = get_settings()
    fastapi_kwargs: dict[str, Any] = {}
    if "telemetry" in inspect.signature(FastAPI.__init__).parameters:
        # Cosmivo enforces PII-redacted structured logging via app.core.logging; bypass FastAPI's OTel bridge
        # so unredacted validation logging or incompatible OpenTelemetry _logs.get_logger signatures never run.
        fastapi_kwargs["telemetry"] = {
            "tracing": False,
            "metrics": False,
            "logs": False,
            "operation_spans": False,
            "auto_configure": False,
        }

    app = FastAPI(
        title="Cosmivo Control Plane API",
        version="0.2.0",
        description="Cosmivo P0 Pilot Control Plane API (Supabase Auth + PostgreSQL + Voice Gateway)",
        docs_url="/v1/docs" if cfg.cosmivo_env != "production" else None,
        openapi_url="/v1/openapi.json" if cfg.cosmivo_env != "production" else None,
        lifespan=lifespan,
        **fastapi_kwargs,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=["X-Request-Id"],
    )

    @app.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-Id") or f"req_{uuid4().hex[:16]}"
        token_req = request_id_ctx.set(req_id)
        token_ten = tenant_id_ctx.set("-")
        token_call = call_id_ctx.set("-")
        token_camp = campaign_id_ctx.set("-")
        try:
            response = await call_next(request)
            response.headers["X-Request-Id"] = req_id
            return response
        finally:
            request_id_ctx.reset(token_req)
            tenant_id_ctx.reset(token_ten)
            call_id_ctx.reset(token_call)
            campaign_id_ctx.reset(token_camp)

    register_exception_handlers(app)

    @app.get("/", tags=["System"], include_in_schema=False)
    def service_index() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "cosmivo-api",
            "health": "/healthz",
        }

    @app.get("/healthz", tags=["System"])
    def healthcheck() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "cosmivo-api",
            "env": cfg.cosmivo_env,
            "auth_mode": cfg.cosmivo_auth_mode,
        }

    v1_router = _build_api_router()
    app.include_router(v1_router, prefix="/v1")
    app.include_router(v1_router, prefix="/api/v1", include_in_schema=False)

    return app


app = create_app()
