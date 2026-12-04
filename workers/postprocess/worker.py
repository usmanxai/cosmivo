from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import AgentVersion, Call, Job
from app.services.call_state import run_postprocess_for_call


def process_postprocess_job(db: Session, *, job: Job) -> dict:
    call_id = str((job.payload or {}).get("call_id") or "")
    call = db.scalar(select(Call).where(Call.id == call_id, Call.workspace_id == job.workspace_id))
    if not call:
        job.status = "failed"
        job.last_error = "CALL_NOT_FOUND"
        db.commit()
        return {"status": "failed"}

    version = db.scalar(
        select(AgentVersion).where(
            AgentVersion.id == call.agent_version_id,
            AgentVersion.workspace_id == call.workspace_id,
        )
    )
    if not version:
        job.status = "failed"
        job.last_error = "AGENT_VERSION_NOT_FOUND"
        db.commit()
        return {"status": "failed"}

    outcome = run_postprocess_for_call(
        db,
        call=call,
        agent_config=version.config or {},
    )
    job.status = "completed"
    db.commit()
    return {
        "status": "completed",
        "call_id": call.id,
        "disposition": outcome.disposition,
        "review_required": outcome.review_required,
    }
