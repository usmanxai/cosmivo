from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import WorkspaceContext, get_workspace_context, require_roles
from app.core.errors import CosmivoError
from app.db.models import KnowledgeChunk, KnowledgeSource
from app.db.session import get_db
from app.services.knowledge import (
    create_knowledge_source,
    delete_knowledge_source,
    search_workspace_knowledge,
    update_knowledge_source,
)

router = APIRouter(prefix="/knowledge-sources", tags=["Knowledge Base"])


class CreateKnowledgeRequest(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    content: str = Field(min_length=10, max_length=50000)
    agent_id: str | None = None
    type: str = Field(default="text")
    filename: str | None = None


class UpdateKnowledgeRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    content: str | None = Field(default=None, min_length=10, max_length=50000)
    agent_id: str | None = None


class SearchKnowledgeRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    source_ids: list[str] | None = None
    top_k: int = Field(default=4, ge=1, le=10)


def _serialize_source(source: KnowledgeSource, chunk_count: int) -> dict:
    return {
        "id": source.id,
        "workspace_id": source.workspace_id,
        "agent_id": source.agent_id,
        "title": source.title,
        "type": source.type,
        "content": source.content_ref,
        "storage_bucket": source.storage_bucket,
        "storage_path": source.storage_path,
        "status": source.status,
        "chunk_count": chunk_count,
        "created_at": source.created_at.isoformat(),
        "updated_at": source.updated_at.isoformat(),
    }


@router.get("")
def list_knowledge_sources(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    sources = db.scalars(
        select(KnowledgeSource)
        .where(KnowledgeSource.workspace_id == ctx.workspace_id)
        .order_by(KnowledgeSource.created_at.desc())
        .limit(limit)
    ).all()
    counts = dict(
        db.execute(
            select(KnowledgeChunk.source_id, func.count(KnowledgeChunk.id))
            .where(KnowledgeChunk.workspace_id == ctx.workspace_id)
            .group_by(KnowledgeChunk.source_id)
        ).all()
    )
    items = [_serialize_source(s, int(counts.get(s.id, 0))) for s in sources]
    return {"items": items, "total": len(items)}


@router.post("", status_code=201)
def create_source(
    body: CreateKnowledgeRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    source_type = body.type if body.type in {"text", "document", "url"} else "text"
    source, chunk_count = create_knowledge_source(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        title=body.title,
        content=body.content,
        agent_id=body.agent_id,
        source_type=source_type,
        filename=body.filename,
        settings=settings,
    )
    return _serialize_source(source, chunk_count)


@router.patch("/{source_id}")
def patch_source(
    source_id: str,
    body: UpdateKnowledgeRequest,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    source, chunk_count = update_knowledge_source(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        source_id=source_id,
        title=body.title,
        content=body.content,
        agent_id=body.agent_id,
        settings=settings,
    )
    return _serialize_source(source, chunk_count)


@router.delete("/{source_id}")
def remove_source(
    source_id: str,
    ctx: WorkspaceContext = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    delete_knowledge_source(
        db,
        workspace_id=ctx.workspace_id,
        actor_id=ctx.actor_id,
        source_id=source_id,
        settings=settings,
    )
    return {"deleted": True, "id": source_id}


@router.post("/search")
def search_sources(
    body: SearchKnowledgeRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    if body.source_ids:
        valid = set(
            db.scalars(
                select(KnowledgeSource.id).where(
                    KnowledgeSource.workspace_id == ctx.workspace_id,
                    KnowledgeSource.id.in_(body.source_ids),
                )
            ).all()
        )
        if any(sid not in valid for sid in body.source_ids):
            raise CosmivoError(404, "KNOWLEDGE_SOURCE_NOT_FOUND", "Knowledge source not accessible")
    results = search_workspace_knowledge(
        db,
        workspace_id=ctx.workspace_id,
        query=body.query,
        source_ids=body.source_ids,
        top_k=body.top_k,
    )
    return {"items": results, "total": len(results)}
