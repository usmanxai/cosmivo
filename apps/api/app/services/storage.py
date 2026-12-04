from __future__ import annotations

import hashlib
import hmac
import os
import time
from pathlib import Path
from urllib.parse import quote

from app.core.config import Settings
from app.core.errors import CosmivoError
from app.core.supabase import (
    supabase_storage_delete,
    supabase_storage_signed_url,
    supabase_storage_upload,
)
from packages.database import COSMIVO_STORAGE_BUCKETS, workspace_storage_path

_LOCAL_STORAGE_ROOT = (
    Path("/tmp/cosmivo_storage") if os.getenv("VERCEL") else Path(".data/storage")
)


def store_private_object(
    *,
    settings: Settings,
    bucket: str,
    workspace_id: str,
    resource_id: str,
    filename: str,
    content: bytes,
    content_type: str,
) -> tuple[str, str]:
    """Store private workspace asset in Supabase Storage (or local private dir offline)."""
    if bucket not in COSMIVO_STORAGE_BUCKETS.values():
        raise CosmivoError(400, "INVALID_STORAGE_BUCKET", "Unsupported storage bucket")

    object_path = workspace_storage_path(workspace_id, resource_id, filename)
    if settings.effective_storage_mode == "supabase":
        stored = supabase_storage_upload(
            settings=settings,
            bucket=bucket,
            object_path=object_path,
            content=content,
            content_type=content_type,
        )
        return bucket, stored

    target = _LOCAL_STORAGE_ROOT / bucket / object_path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return bucket, object_path


def sign_private_object_url(
    *,
    settings: Settings,
    bucket: str,
    workspace_id: str,
    object_path: str,
    expires_in: int = 300,
) -> str:
    """Enforce workspace path prefix invariant and return short-lived signed URL."""
    clean_path = object_path.lstrip("/")
    if not clean_path.startswith(f"{workspace_id}/"):
        raise CosmivoError(403, "STORAGE_TENANT_VIOLATION", "Object path does not belong to workspace")

    if settings.effective_storage_mode == "supabase":
        return supabase_storage_signed_url(
            settings=settings,
            bucket=bucket,
            object_path=clean_path,
            expires_in=expires_in,
        )

    expires_at = int(time.time()) + expires_in
    msg = f"{bucket}:{clean_path}:{expires_at}".encode()
    sig = hmac.new(settings.cosmivo_jwt_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return (
        f"{settings.cosmivo_base_url.rstrip('/')}/v1/storage/signed"
        f"?bucket={quote(bucket)}&path={quote(clean_path)}&exp={expires_at}&sig={sig}"
    )


def verify_local_signed_object(
    *,
    settings: Settings,
    bucket: str,
    object_path: str,
    expires_at: int,
    signature: str,
) -> Path:
    if int(time.time()) >= expires_at:
        raise CosmivoError(403, "SIGNED_URL_EXPIRED", "Signed storage link has expired")
    clean_path = object_path.lstrip("/")
    msg = f"{bucket}:{clean_path}:{expires_at}".encode()
    expected = hmac.new(settings.cosmivo_jwt_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature.strip().lower()):
        raise CosmivoError(403, "INVALID_SIGNATURE", "Invalid storage URL signature")

    target = (_LOCAL_STORAGE_ROOT / bucket / clean_path).resolve()
    root = (_LOCAL_STORAGE_ROOT / bucket).resolve()
    if not str(target).startswith(str(root)) or not target.is_file():
        raise CosmivoError(404, "STORAGE_OBJECT_NOT_FOUND", "Private storage asset not found")
    return target


def delete_private_object(
    *,
    settings: Settings,
    bucket: str,
    workspace_id: str,
    object_path: str,
) -> None:
    clean_path = object_path.lstrip("/")
    if not clean_path.startswith(f"{workspace_id}/"):
        raise CosmivoError(403, "STORAGE_TENANT_VIOLATION", "Object path does not belong to workspace")
    if settings.effective_storage_mode == "supabase":
        supabase_storage_delete(settings=settings, bucket=bucket, object_path=clean_path)
        return
    target = _LOCAL_STORAGE_ROOT / bucket / clean_path
    if target.is_file():
        target.unlink()
