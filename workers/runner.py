from __future__ import annotations

import asyncio

import app.db.session as db_session
from app.core.config import get_settings
from app.db.session import init_db
from workers.dispatcher.worker import claim_next_job, process_dispatch_job
from workers.postprocess.worker import process_postprocess_job
from workers.webhooks.worker import process_pending_outbox_events


async def run_once() -> int:
    settings = get_settings()
    processed = 0
    with db_session.SessionLocal() as db:
        while True:
            job = claim_next_job(
                db,
                kinds=["dispatch_instant_lead", "dispatch_single_call", "dispatch_campaign_call", "postprocess_call"],
            )
            if not job:
                break
            processed += 1
            if job.kind == "postprocess_call":
                process_postprocess_job(db, job=job)
            else:
                await process_dispatch_job(db, job=job, settings=settings)

        processed += await process_pending_outbox_events(db)
    return processed


async def main() -> None:
    init_db()
    while True:
        count = await run_once()
        if count == 0:
            await asyncio.sleep(2.0)


if __name__ == "__main__":
    asyncio.run(main())
