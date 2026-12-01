from __future__ import annotations

import sys
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

# Ensure both `apps/api` (`app.*`) and monorepo root (`engine.*`, `workers.*`) are importable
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


def create_app() -> FastAPI:
    cfg = get_settings()
    app = FastAPI(
        title="Cosmivo Control Plane API",
        version="0.1.0",
        description="Cosmivo P0 Pilot REST & Media Gateway (/v1)",
        docs_url="/v1/docs" if cfg.cosmivo_env != "production" else None,
        openapi_url="/v1/openapi.json" if cfg.cosmivo_env != "production" else None,
        lifespan=lifespan,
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

    @app.get("/healthz", tags=["System"])
    def healthcheck() -> dict[str, str]:
        return {"status": "ok", "service": "cosmivo-api", "env": cfg.cosmivo_env}

    app.include_router(public.router, prefix="/v1")
    app.include_router(auth.router, prefix="/v1")
    app.include_router(workspaces.router, prefix="/v1")
    app.include_router(voices.router, prefix="/v1")
    app.include_router(agents.router, prefix="/v1")
    app.include_router(knowledge.router, prefix="/v1")
    app.include_router(contacts.router, prefix="/v1")
    app.include_router(calls.router, prefix="/v1")
    app.include_router(campaigns.router, prefix="/v1")
    app.include_router(billing.router, prefix="/v1")
    app.include_router(settings_router.router, prefix="/v1")
    app.include_router(admin.router, prefix="/v1")
    app.include_router(media.router, prefix="/v1")

    return app


app = create_app()
