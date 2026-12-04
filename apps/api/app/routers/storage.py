from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse

from app.core.config import Settings, get_settings
from app.core.errors import CosmivoError
from app.services.storage import verify_local_signed_object

router = APIRouter(prefix="/storage", tags=["Private Storage"])


@router.get("/signed")
def download_signed_local_object(
    bucket: str = Query(...),
    path: str = Query(...),
    exp: int = Query(...),
    sig: str = Query(...),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    """Offline dev signed object download (production uses Supabase Storage signed URLs)."""
    if settings.effective_storage_mode == "supabase":
        raise CosmivoError(404, "STORAGE_ROUTE_DISABLED", "Use Supabase Storage signed URL directly")
    target = verify_local_signed_object(
        settings=settings,
        bucket=bucket,
        object_path=path,
        expires_at=exp,
        signature=sig,
    )
    return FileResponse(path=target)
