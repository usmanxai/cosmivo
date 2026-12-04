from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import WorkspaceContext, get_workspace_context
from app.db.models import Voice
from app.db.session import get_db

router = APIRouter(prefix="/voices", tags=["Voices"])


@router.get("")
def list_voices(
    locale: str | None = Query(default=None),
    _: WorkspaceContext = Depends(get_workspace_context),
    db: Session = Depends(get_db),
) -> dict:
    stmt = select(Voice).where(Voice.enabled.is_(True))
    if locale:
        stmt = stmt.where(Voice.locale == locale)
    rows = db.scalars(stmt.order_by(Voice.locale.asc(), Voice.display_name.asc())).all()
    items = [
        {
            "id": v.id,
            "provider": v.provider,
            "provider_voice_id": v.provider_voice_id,
            "display_name": v.display_name,
            "locale": v.locale,
            "language_label": v.language_label,
            "style": v.style,
            "enabled": v.enabled,
        }
        for v in rows
    ]
    return {"items": items, "total": len(items)}
