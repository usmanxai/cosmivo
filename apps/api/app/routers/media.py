from __future__ import annotations

import base64
import secrets
from datetime import UTC, datetime

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

import app.db.session as db_session
from app.core.config import get_settings
from app.core.logging import call_id_ctx, get_logger, tenant_id_ctx
from app.core.security import sha256_hex
from app.db.models import AgentVersion, Call, CallMessage, CallTranscript, VoiceSession
from app.services.call_state import run_postprocess_for_call, transition_call_status
from app.services.knowledge import search_workspace_knowledge
from engine.adapters.registry import build_provider_bundle
from engine.pipeline.runtime import CosmivoVoiceRuntime

router = APIRouter(tags=["Real-Time Browser Media"])
logger = get_logger("media")

_MAX_WS_PAYLOAD_BYTES = 262_144


@router.websocket("/media/{session_id}")
async def browser_media_gateway(
    websocket: WebSocket,
    session_id: str,
    token: str = Query(...),
) -> None:
    """WS /v1/media/{session_id}: Single-use short-lived credential browser test gateway (FR-04)."""
    settings = get_settings()
    with db_session.SessionLocal() as db:
        session = db.get(VoiceSession, session_id)
        if not session:
            await websocket.close(code=4404, reason="Voice session not found")
            return
        if session.session_type != "browser_test":
            await websocket.close(code=4403, reason="PSTN media streaming not permitted on this socket")
            return
        if session.used_at is not None:
            await websocket.close(code=4401, reason="Single-use media token already consumed")
            return
        exp = session.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=UTC)
        if datetime.now(UTC) >= exp:
            await websocket.close(code=4401, reason="Voice session token expired")
            return
        if not secrets.compare_digest(session.token_hash, sha256_hex(token)):
            await websocket.close(code=4401, reason="Invalid voice session token")
            return

        call = db.get(Call, session.call_id)
        version = db.get(AgentVersion, session.agent_version_id)
        if not call or not version or call.direction != "browser_test":
            await websocket.close(code=4403, reason="Invalid browser test call record")
            return

        session.used_at = datetime.now(UTC)
        transition_call_status(call, "dialing")
        transition_call_status(call, "connected")
        db.commit()

        workspace_id = session.workspace_id
        call_id = call.id
        agent_config = dict(version.config or {})

    tenant_id_ctx.set(workspace_id)
    call_id_ctx.set(call_id)
    await websocket.accept()

    bundle = build_provider_bundle(settings)
    opt_out_triggered = False

    def _retrieve(query: str) -> list[dict]:
        with db_session.SessionLocal() as rdb:
            return search_workspace_knowledge(
                rdb,
                workspace_id=workspace_id,
                query=query,
                source_ids=list(agent_config.get("knowledge_source_ids") or []) or None,
                top_k=3,
            )

    def _on_opt_out(_: str) -> None:
        nonlocal opt_out_triggered
        opt_out_triggered = True

    runtime = CosmivoVoiceRuntime(
        stt=bundle.stt,
        llm=bundle.llm,
        tts=bundle.tts,
        tenant_id=workspace_id,
        call_id=call_id,
        agent_config=agent_config,
        knowledge_retriever=_retrieve,
        on_opt_out=_on_opt_out,
    )

    seq = 0
    started_info = await runtime.start_session(session_id=session_id, agent_config=agent_config)
    opening_text = str(started_info["opening_message"])

    with db_session.SessionLocal() as db:
        db.add(
            CallTranscript(
                workspace_id=workspace_id,
                call_id=call_id,
                seq=seq,
                speaker="agent",
                text=opening_text,
                is_partial=False,
                start_ms=0,
                end_ms=400,
            )
        )
        db.add(
            CallMessage(
                workspace_id=workspace_id,
                call_id=call_id,
                seq=seq,
                role="agent",
                content=opening_text,
                meta_json={"event": "opening"},
            )
        )
        db.commit()
    seq += 1

    await websocket.send_json(
        {
            "type": "session_ready",
            "session_id": session_id,
            "call_id": call_id,
            "pstn_isolated": True,
            "locale": started_info["locale"],
            "voice_id": started_info["voice_id"],
            "provider_modes": {
                "stt": bundle.stt_mode,
                "llm": bundle.llm_mode,
                "tts": bundle.tts_mode,
            },
        }
    )
    await websocket.send_json(
        {
            "type": "transcript",
            "seq": 0,
            "speaker": "agent",
            "text": opening_text,
            "is_partial": False,
        }
    )

    try:
        while True:
            msg = await websocket.receive_json()
            mtype = str(msg.get("type", ""))

            if mtype == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if mtype == "barge_in":
                turn_id = str(msg.get("turn_id") or runtime.active_turn_id or "active")
                stop_ms = await runtime.interrupt(turn_id=turn_id)
                await websocket.send_json({"type": "interrupted", "turn_id": turn_id, "stop_ms": stop_ms})
                continue

            if mtype == "end_session":
                break

            if mtype in {"caller_text", "audio_chunk"}:
                if mtype == "caller_text":
                    text_input = str(msg.get("text", "")).strip()
                    if len(text_input.encode("utf-8")) > _MAX_WS_PAYLOAD_BYTES:
                        await websocket.send_json({"type": "error", "code": "PAYLOAD_TOO_LARGE"})
                        continue
                    caller_payload: bytes | str = text_input
                else:
                    raw_b64 = str(msg.get("audio_b64", ""))
                    if len(raw_b64) > _MAX_WS_PAYLOAD_BYTES:
                        await websocket.send_json({"type": "error", "code": "PAYLOAD_TOO_LARGE"})
                        continue
                    caller_payload = base64.b64decode(raw_b64) if raw_b64 else b""

                await websocket.send_json({"type": "status", "state": "processing"})
                turn = await runtime.process_turn(caller_input=caller_payload)

                with db_session.SessionLocal() as db:
                    if turn.caller_text:
                        db.add(
                            CallTranscript(
                                workspace_id=workspace_id,
                                call_id=call_id,
                                seq=seq,
                                speaker="caller",
                                text=turn.caller_text,
                                is_partial=False,
                                start_ms=seq * 1500,
                                end_ms=seq * 1500 + 800,
                            )
                        )
                        db.add(
                            CallMessage(
                                workspace_id=workspace_id,
                                call_id=call_id,
                                seq=seq,
                                role="caller",
                                content=turn.caller_text,
                                meta_json={"turn_id": turn.turn_id},
                            )
                        )
                        await websocket.send_json(
                            {
                                "type": "transcript",
                                "seq": seq,
                                "speaker": "caller",
                                "text": turn.caller_text,
                                "is_partial": False,
                            }
                        )
                        seq += 1

                    if turn.delivered_text:
                        db.add(
                            CallTranscript(
                                workspace_id=workspace_id,
                                call_id=call_id,
                                seq=seq,
                                speaker="agent",
                                text=turn.delivered_text,
                                is_partial=turn.interrupted,
                                start_ms=seq * 1500,
                                end_ms=seq * 1500 + 900,
                            )
                        )
                        db.add(
                            CallMessage(
                                workspace_id=workspace_id,
                                call_id=call_id,
                                seq=seq,
                                role="agent",
                                content=turn.delivered_text,
                                meta_json={"turn_id": turn.turn_id, "interrupted": turn.interrupted},
                            )
                        )
                        await websocket.send_json(
                            {
                                "type": "transcript",
                                "seq": seq,
                                "speaker": "agent",
                                "text": turn.delivered_text,
                                "is_partial": turn.interrupted,
                            }
                        )
                        seq += 1
                    db.commit()

                await websocket.send_json(
                    {
                        "type": "agent_turn_complete",
                        "turn_id": turn.turn_id,
                        "audio_b64": turn.audio_b64,
                        "audio_codec": turn.audio_codec,
                        "tool_events": turn.tool_events,
                        "metrics": turn.metrics,
                        "error": turn.error,
                    }
                )
    except WebSocketDisconnect:
        logger.info("Browser voice test disconnected")
    finally:
        await runtime.terminate(reason="session_ended")
        with db_session.SessionLocal() as db:
            call = db.get(Call, call_id)
            if call:
                transition_call_status(call, "completed")
                outcome = run_postprocess_for_call(
                    db,
                    call=call,
                    agent_config=agent_config,
                    latency_metrics={"turns": runtime.emit_metrics()},
                    explicit_opt_out=opt_out_triggered,
                )
                db.commit()
                try:
                    await websocket.send_json(
                        {
                            "type": "session_ended",
                            "call_id": call.id,
                            "disposition": outcome.disposition,
                            "summary": outcome.summary,
                            "extraction": outcome.extraction,
                            "review_required": outcome.review_required,
                            "review_reason": outcome.review_reason,
                        }
                    )
                except Exception:
                    pass
