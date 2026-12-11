from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx
import jwt
from jwt import PyJWKClient

from app.core.config import Settings
from app.core.errors import CosmivoError

_JWKS_CLIENTS: dict[str, PyJWKClient] = {}


@dataclass(slots=True)
class VerifiedSupabaseIdentity:
    user_id: str
    email: str
    full_name: str
    email_verified: bool
    mfa_enabled: bool
    raw_claims: dict[str, Any]


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    client = _JWKS_CLIENTS.get(jwks_url)
    if client is None:
        client = PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
        _JWKS_CLIENTS[jwks_url] = client
    return client


def _parse_identity_claims(claims: dict[str, Any]) -> VerifiedSupabaseIdentity:
    user_id = str(claims.get("sub") or "").strip()
    if not user_id:
        raise CosmivoError(401, "INVALID_TOKEN", "Supabase JWT is missing subject (sub)")

    email = str(claims.get("email") or "").strip().lower()
    if not email:
        raise CosmivoError(401, "INVALID_TOKEN", "Supabase JWT is missing email claim")

    raw_user_meta = claims.get("user_metadata")
    user_meta: dict[str, Any] = raw_user_meta if isinstance(raw_user_meta, dict) else {}
    raw_app_meta = claims.get("app_metadata")
    app_meta: dict[str, Any] = raw_app_meta if isinstance(raw_app_meta, dict) else {}
    full_name = str(user_meta.get("full_name") or claims.get("full_name") or "").strip()

    confirmed = claims.get("email_confirmed_at") or app_meta.get("email_confirmed_at")
    raw_verified = claims.get("email_verified")
    meta_verified = user_meta.get("email_verified")
    if isinstance(raw_verified, bool):
        email_verified = raw_verified
    elif isinstance(meta_verified, bool):
        email_verified = meta_verified
    else:
        email_verified = bool(confirmed)

    aal = str(claims.get("aal") or "").lower()
    mfa_enabled = aal == "aal2" or bool(claims.get("mfa_enabled", False))
    return VerifiedSupabaseIdentity(
        user_id=user_id,
        email=email,
        full_name=full_name,
        email_verified=email_verified,
        mfa_enabled=mfa_enabled,
        raw_claims=claims,
    )


def verify_supabase_access_token(token: str, settings: Settings) -> VerifiedSupabaseIdentity:
    """Verify Supabase Auth access token (JWKS asymmetric, HS256 secret, or GoTrue user API)."""
    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError as exc:
        raise CosmivoError(401, "INVALID_TOKEN", "Malformed authentication JWT") from exc

    alg = str(header.get("alg") or "")

    # 1. Symmetric HS256/HS384/HS512 verification (Supabase JWT secret or configured dev/test secret)
    if alg.startswith("HS"):
        secret = (
            settings.supabase_jwt_secret
            if settings.supabase_jwt_secret
            else (settings.cosmivo_jwt_secret if settings.cosmivo_env in {"development", "test"} else "")
        )
        if not secret:
            raise CosmivoError(401, "AUTH_MISCONFIGURED", "SUPABASE_JWT_SECRET is required for HS JWT verification")
        try:
            claims = jwt.decode(
                token,
                secret,
                algorithms=[alg],
                options={"verify_aud": False, "require": ["exp", "sub"]},
            )
        except jwt.ExpiredSignatureError as exc:
            raise CosmivoError(401, "TOKEN_EXPIRED", "Authentication token has expired") from exc
        except jwt.InvalidTokenError as exc:
            raise CosmivoError(401, "INVALID_TOKEN", "Authentication token signature or claims invalid") from exc

        aud = claims.get("aud")
        if aud is not None and aud != "authenticated" and "authenticated" not in (aud if isinstance(aud, list) else []):
            raise CosmivoError(401, "INVALID_TOKEN", "Token audience is not authenticated")
        return _parse_identity_claims(claims)

    # 2. Asymmetric RS256/ES256/EdDSA verification via Supabase JWKS
    if settings.supabase_url and alg in {"RS256", "ES256", "EdDSA"}:
        try:
            signing_key = _get_jwks_client(settings.supabase_url).get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                audience="authenticated",
                options={"require": ["exp", "sub"]},
            )
            return _parse_identity_claims(claims)
        except jwt.ExpiredSignatureError as exc:
            raise CosmivoError(401, "TOKEN_EXPIRED", "Authentication token has expired") from exc
        except jwt.PyJWTError:
            pass

    # 3. Authoritative fallback via Supabase Auth /auth/v1/user (never exposes service role key)
    if settings.supabase_url and settings.supabase_anon_key:
        try:
            res = httpx.get(
                f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
                headers={
                    "apikey": settings.supabase_anon_key,
                    "Authorization": f"Bearer {token}",
                },
                timeout=5.0,
            )
        except httpx.HTTPError as exc:
            raise CosmivoError(502, "SUPABASE_UNREACHABLE", "Unable to reach Supabase Auth service") from exc
        if res.status_code == 200:
            try:
                data = res.json()
            except ValueError as exc:
                raise CosmivoError(502, "SUPABASE_INVALID_RESPONSE", "Invalid response from Supabase Auth") from exc
            user_id = str(data.get("id") or "").strip()
            user_email = str(data.get("email") or "").strip().lower()
            if not user_id or not user_email:
                raise CosmivoError(401, "INVALID_TOKEN", "Supabase Auth user profile incomplete")
            meta = data.get("user_metadata") or {}
            return VerifiedSupabaseIdentity(
                user_id=user_id,
                email=user_email,
                full_name=str(meta.get("full_name") or "").strip(),
                email_verified=bool(data.get("email_confirmed_at") or data.get("confirmed_at")),
                mfa_enabled=bool(data.get("factors")),
                raw_claims=data,
            )

    raise CosmivoError(401, "INVALID_TOKEN", "Unable to verify Supabase Auth token")


def supabase_auth_signup(
    *,
    settings: Settings,
    email: str,
    password: str,
    full_name: str,
) -> dict[str, Any]:
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise CosmivoError(503, "SUPABASE_NOT_CONFIGURED", "Supabase Auth URL and anon key are not configured")

    try:
        res = httpx.post(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/signup",
            headers={
                "apikey": settings.supabase_anon_key,
                "Content-Type": "application/json",
            },
            json={"email": email, "password": password, "data": {"full_name": full_name}},
            timeout=8.0,
        )
    except httpx.HTTPError as exc:
        raise CosmivoError(502, "SUPABASE_UNREACHABLE", "Unable to reach Supabase Auth service") from exc
    try:
        payload = res.json() if res.content else {}
    except ValueError:
        payload = {}
    if res.status_code >= 400:
        msg = str(
            payload.get("msg")
            or payload.get("error_description")
            or payload.get("message")
            or "Supabase signup failed"
        )
        code = "EMAIL_ALREADY_REGISTERED" if "already" in msg.lower() else "AUTH_SIGNUP_FAILED"
        raise CosmivoError(409 if code == "EMAIL_ALREADY_REGISTERED" else 400, code, msg)
    return payload


def supabase_auth_login(
    *,
    settings: Settings,
    email: str,
    password: str,
) -> dict[str, Any]:
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise CosmivoError(503, "SUPABASE_NOT_CONFIGURED", "Supabase Auth URL and anon key are not configured")

    try:
        res = httpx.post(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/token?grant_type=password",
            headers={
                "apikey": settings.supabase_anon_key,
                "Content-Type": "application/json",
            },
            json={"email": email, "password": password},
            timeout=8.0,
        )
    except httpx.HTTPError as exc:
        raise CosmivoError(502, "SUPABASE_UNREACHABLE", "Unable to reach Supabase Auth service") from exc
    try:
        payload = res.json() if res.content else {}
    except ValueError:
        payload = {}
    if res.status_code >= 400:
        msg = str(
            payload.get("msg")
            or payload.get("error_description")
            or payload.get("message")
            or "Invalid credentials"
        )
        raise CosmivoError(401, "INVALID_CREDENTIALS", msg)
    return payload


def _service_headers(settings: Settings, *, content_type: str | None = None) -> dict[str, str]:
    """Build headers for Supabase secret keys (sb_secret_* via apikey, legacy JWT via Bearer + apikey)."""
    key = settings.supabase_service_role_key.strip()
    headers: dict[str, str] = {"apikey": key}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {key}"
    if content_type:
        headers["Content-Type"] = content_type
    return headers


def supabase_storage_upload(
    *,
    settings: Settings,
    bucket: str,
    object_path: str,
    content: bytes,
    content_type: str,
) -> str:
    """Server-side upload to private Supabase Storage bucket using service role credentials only."""
    encoded_path = quote(object_path.lstrip("/"), safe="/")
    url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}/{encoded_path}"
    headers = _service_headers(settings, content_type=content_type)
    headers["x-upsert"] = "true"
    res = httpx.post(
        url,
        headers=headers,
        content=content,
        timeout=15.0,
    )
    if res.status_code >= 400:
        raise CosmivoError(502, "STORAGE_UPLOAD_FAILED", "Failed to store object in Supabase Storage")
    return object_path


def supabase_storage_signed_url(
    *,
    settings: Settings,
    bucket: str,
    object_path: str,
    expires_in: int = 300,
) -> str:
    encoded_path = quote(object_path.lstrip("/"), safe="/")
    url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/sign/{bucket}/{encoded_path}"
    res = httpx.post(
        url,
        headers=_service_headers(settings, content_type="application/json"),
        json={"expiresIn": expires_in},
        timeout=8.0,
    )
    if res.status_code >= 400:
        raise CosmivoError(502, "STORAGE_SIGN_FAILED", "Failed to sign private storage URL")
    data = res.json()
    signed_rel = str(data.get("signedURL") or data.get("signedUrl") or "")
    if signed_rel.startswith("http"):
        return signed_rel
    return f"{settings.supabase_url.rstrip('/')}/storage/v1{signed_rel}"


def supabase_storage_delete(
    *,
    settings: Settings,
    bucket: str,
    object_path: str,
) -> None:
    url = f"{settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}"
    res = httpx.request(
        "DELETE",
        url,
        headers=_service_headers(settings, content_type="application/json"),
        json={"prefixes": [object_path.lstrip("/")]},
        timeout=8.0,
    )
    if res.status_code >= 400 and res.status_code != 404:
        raise CosmivoError(502, "STORAGE_DELETE_FAILED", "Failed to delete storage object")


def supabase_insert_demo_request(
    *,
    settings: Settings,
    record: dict[str, Any],
) -> bool:
    """Persist a public Book Demo submission into Supabase PostgREST using service credentials."""
    if not settings.supabase_url or not settings.supabase_service_role_key:
        return False
    url = f"{settings.supabase_url.rstrip('/')}/rest/v1/demo_requests"
    headers = _service_headers(settings, content_type="application/json")
    headers["Prefer"] = "return=minimal"
    try:
        res = httpx.post(
            url,
            headers=headers,
            json=record,
            timeout=6.0,
        )
    except httpx.HTTPError:
        return False
    return res.status_code < 400
