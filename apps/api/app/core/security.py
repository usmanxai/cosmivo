from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import secrets
import socket
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Any
from urllib.parse import urlparse

from app.core.errors import CosmivoError

_PBKDF2_ITERATIONS = 310_000


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${_b64url_encode(salt)}${_b64url_encode(digest)}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iter_s, salt_b64, digest_b64 = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_s)
        salt = _b64url_decode(salt_b64)
        expected = _b64url_decode(digest_b64)
    except Exception:
        return False
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)


def create_access_token(payload: dict[str, Any], secret: str, ttl_seconds: int) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    body = {**payload, "iat": now, "exp": now + ttl_seconds}
    encoded_header = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    encoded_body = _b64url_encode(json.dumps(body, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{encoded_header}.{encoded_body}"
    signature = hmac.new(secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest()
    return f"{signing_input}.{_b64url_encode(signature)}"


def decode_access_token(token: str, secret: str) -> dict[str, Any]:
    try:
        header_b64, body_b64, sig_b64 = token.split(".", 2)
    except ValueError as exc:
        raise CosmivoError(401, "INVALID_TOKEN", "Malformed authentication token") from exc

    signing_input = f"{header_b64}.{body_b64}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
    except Exception as exc:
        raise CosmivoError(401, "INVALID_TOKEN", "Invalid token signature encoding") from exc

    if not hmac.compare_digest(actual_sig, expected_sig):
        raise CosmivoError(401, "INVALID_TOKEN", "Authentication token signature invalid")

    try:
        payload = json.loads(_b64url_decode(body_b64).decode("utf-8"))
    except Exception as exc:
        raise CosmivoError(401, "INVALID_TOKEN", "Invalid token payload") from exc

    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or int(time.time()) >= int(exp):
        raise CosmivoError(401, "TOKEN_EXPIRED", "Authentication token has expired")
    return payload


def sha256_hex(raw: str | bytes) -> str:
    data = raw.encode("utf-8") if isinstance(raw, str) else raw
    return hashlib.sha256(data).hexdigest()


def generate_api_key() -> tuple[str, str, str]:
    """Return (plaintext_secret, prefix, sha256_hash)."""
    token = secrets.token_urlsafe(32)
    plaintext = f"csmv_live_{token}"
    prefix = plaintext[:16]
    return plaintext, prefix, sha256_hex(plaintext)


def generate_media_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, sha256_hex(token)


def verify_webhook_hmac(
    raw_body: bytes,
    signature_header: str | None,
    secret: str,
    timestamp_header: str | None = None,
    max_skew_seconds: int = 300,
) -> bool:
    """Verify HMAC-SHA256 webhook signature over timestamp + raw body (or raw body if timestamp omitted)."""
    if not secret or not signature_header:
        return False
    provided = signature_header.removeprefix("sha256=").strip()
    if timestamp_header is not None:
        try:
            ts = int(timestamp_header)
        except ValueError:
            return False
        if abs(int(time.time()) - ts) > max_skew_seconds:
            return False
        signed_payload = f"{ts}.".encode() + raw_body
    else:
        signed_payload = raw_body
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, provided.lower())


def validate_public_https_url(url: str, resolve_dns: bool = True) -> str:
    """SSRF & DNS-rebinding guard for outbound webhook destinations (PRD Section 12 & 13)."""
    parsed = urlparse(url)
    if parsed.scheme.lower() != "https":
        raise CosmivoError(422, "INVALID_WEBHOOK_URL", "Callback URL must use HTTPS")
    hostname = parsed.hostname
    if not hostname:
        raise CosmivoError(422, "INVALID_WEBHOOK_URL", "Callback URL must include a valid hostname")

    lowered = hostname.lower()
    if (
        lowered in {"localhost", "localhost.localdomain"}
        or lowered.endswith(".local")
        or lowered.endswith(".internal")
    ):
        raise CosmivoError(422, "SSRF_BLOCKED", "Private or loopback hostnames are not allowed")

    def _check_ip(ip_str: str) -> None:
        ip = ipaddress.ip_address(ip_str)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            raise CosmivoError(422, "SSRF_BLOCKED", "Private or restricted IP addresses are blocked")

    try:
        _check_ip(hostname)
    except ValueError:
        if resolve_dns:
            try:
                infos = socket.getaddrinfo(hostname, parsed.port or 443, type=socket.SOCK_STREAM)
            except socket.gaierror as exc:
                raise CosmivoError(
                    422, "UNRESOLVABLE_HOST", "Callback hostname could not be resolved"
                ) from exc
            if not infos:
                raise CosmivoError(
                    422, "UNRESOLVABLE_HOST", "Callback hostname resolved no addresses"
                ) from None
            for info in infos:
                sockaddr = info[4]
                if sockaddr:
                    _check_ip(str(sockaddr[0]))

    return url


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check(self, key: str, limit: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                raise CosmivoError(
                    429,
                    "RATE_LIMITED",
                    "Too many requests for this resource; please retry shortly.",
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()
