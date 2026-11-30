from __future__ import annotations

import math
import re
from hashlib import blake2b

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import CosmivoError
from app.db.models import Agent, KnowledgeChunk, KnowledgeSource
from app.services.audit import record_audit_log

_WORD_RE = re.compile(r"[a-zA-Z0-9\u0900-\u097F\u0C00-\u0C7F]+")
EMBEDDING_DIM = 384


def compute_text_embedding(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Deterministic normalized bag-of-tokens hash projection for local/SQLite and pgvector parity."""
    vec = [0.0] * dim
    tokens = _WORD_RE.findall(text.lower())
    if not tokens:
        return vec
    for tok in tokens:
        digest = blake2b(tok.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


def chunk_text(content: str, max_chars: int = 480, overlap: int = 60) -> list[str]:
    cleaned = "\n".join(line.strip() for line in content.splitlines() if line.strip())
    if not cleaned:
        return []
    paragraphs = [p.strip() for p in cleaned.split("\n") if p.strip()]
    chunks: list[str] = []
    current = ""
    for para in paragraphs:
        if len(current) + len(para) + 1 <= max_chars:
            current = f"{current}\n{para}".strip()
        else:
            if current:
                chunks.append(current)
            if len(para) <= max_chars:
                tail = current[-overlap:] if current and overlap > 0 else ""
                current = f"{tail} {para}".strip() if tail else para
            else:
                start = 0
                while start < len(para):
                    end = min(len(para), start + max_chars)
                    chunks.append(para[start:end].strip())
                    if end == len(para):
                        break
                    start = max(0, end - overlap)
                current = ""
    if current:
        chunks.append(current)
    return chunks


def _rebuild_chunks(db: Session, source: KnowledgeSource) -> int:
    existing = db.scalars(
        select(KnowledgeChunk).where(
            KnowledgeChunk.source_id == source.id,
            KnowledgeChunk.tenant_id == source.tenant_id,
        )
    ).all()
    for chunk in existing:
        db.delete(chunk)
    db.flush()

    parts = chunk_text(source.content_ref)
    for idx, part in enumerate(parts):
        db.add(
            KnowledgeChunk(
                tenant_id=source.tenant_id,
                source_id=source.id,
                chunk_index=idx,
                content=part,
                embedding=compute_text_embedding(part),
                meta_json={"title": source.title, "chunk_index": idx},
            )
        )
    return len(parts)


def create_knowledge_source(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    title: str,
    content: str,
    agent_id: str | None = None,
) -> tuple[KnowledgeSource, int]:
    if agent_id:
        agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.tenant_id == tenant_id))
        if not agent:
            raise CosmivoError(404, "AGENT_NOT_FOUND", "Target AI Employee not found in workspace")

    source = KnowledgeSource(
        tenant_id=tenant_id,
        agent_id=agent_id,
        title=title.strip(),
        type="text",
        content_ref=content.strip(),
        status="ready",
    )
    db.add(source)
    db.flush()
    chunk_count = _rebuild_chunks(db, source)
    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="knowledge_source.create",
        resource_type="knowledge_source",
        resource_id=source.id,
        metadata={"title": source.title, "chunk_count": chunk_count},
    )
    db.commit()
    db.refresh(source)
    return source, chunk_count


def update_knowledge_source(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    source_id: str,
    title: str | None = None,
    content: str | None = None,
    agent_id: str | None = None,
) -> tuple[KnowledgeSource, int]:
    source = db.scalar(
        select(KnowledgeSource).where(
            KnowledgeSource.id == source_id,
            KnowledgeSource.tenant_id == tenant_id,
        )
    )
    if not source:
        raise CosmivoError(404, "KNOWLEDGE_SOURCE_NOT_FOUND", "Knowledge source not found")

    if agent_id is not None:
        if agent_id == "":
            source.agent_id = None
        else:
            agent = db.scalar(select(Agent).where(Agent.id == agent_id, Agent.tenant_id == tenant_id))
            if not agent:
                raise CosmivoError(404, "AGENT_NOT_FOUND", "Target AI Employee not found")
            source.agent_id = agent_id

    if title is not None:
        source.title = title.strip()
    if content is not None:
        source.content_ref = content.strip()

    chunk_count = _rebuild_chunks(db, source)
    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="knowledge_source.update",
        resource_type="knowledge_source",
        resource_id=source.id,
        metadata={"title": source.title, "chunk_count": chunk_count},
    )
    db.commit()
    db.refresh(source)
    return source, chunk_count


def delete_knowledge_source(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    source_id: str,
) -> None:
    source = db.scalar(
        select(KnowledgeSource).where(
            KnowledgeSource.id == source_id,
            KnowledgeSource.tenant_id == tenant_id,
        )
    )
    if not source:
        raise CosmivoError(404, "KNOWLEDGE_SOURCE_NOT_FOUND", "Knowledge source not found")

    # Explicitly purge chunks as well as cascade
    chunks = db.scalars(
        select(KnowledgeChunk).where(
            KnowledgeChunk.source_id == source.id,
            KnowledgeChunk.tenant_id == tenant_id,
        )
    ).all()
    for c in chunks:
        db.delete(c)
    db.delete(source)
    record_audit_log(
        db,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="knowledge_source.delete",
        resource_type="knowledge_source",
        resource_id=source_id,
        metadata={},
    )
    db.commit()


def search_tenant_knowledge(
    db: Session,
    *,
    tenant_id: str,
    query: str,
    source_ids: list[str] | None = None,
    top_k: int = 4,
    min_score: float = 0.14,
) -> list[dict]:
    """Retrieve grounded chunks strictly scoped to tenant_id."""
    q_tokens = set(_WORD_RE.findall(query.lower()))
    if not q_tokens:
        return []
    q_vec = compute_text_embedding(query)

    stmt = (
        select(KnowledgeChunk, KnowledgeSource.title)
        .join(KnowledgeSource, KnowledgeSource.id == KnowledgeChunk.source_id)
        .where(
            KnowledgeChunk.tenant_id == tenant_id,
            KnowledgeSource.tenant_id == tenant_id,
        )
    )
    if source_ids:
        stmt = stmt.where(KnowledgeChunk.source_id.in_(source_ids))

    rows = db.execute(stmt).all()
    scored: list[tuple[float, KnowledgeChunk, str]] = []
    for chunk, source_title in rows:
        c_vec = chunk.embedding or []
        cosine = sum(a * b for a, b in zip(q_vec, c_vec, strict=True)) if len(c_vec) == len(q_vec) else 0.0
        c_tokens = set(_WORD_RE.findall(chunk.content.lower()))
        overlap = len(q_tokens & c_tokens) / max(1, len(q_tokens))
        score = round(0.55 * max(0.0, cosine) + 0.45 * overlap, 4)
        if score >= min_score:
            scored.append((score, chunk, source_title))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [
        {
            "chunk_id": chunk.id,
            "source_id": chunk.source_id,
            "source_title": title,
            "content": chunk.content,
            "score": score,
        }
        for score, chunk, title in scored[:top_k]
    ]
