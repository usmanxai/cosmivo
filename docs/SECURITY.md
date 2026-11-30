# Cosmivo Security & Privacy Engineering

Aligned with PRD Section 13 (Security & Privacy Engineering) and Section 14 (India-first Compliance & Safety).

## 1. Multi-Tenant Isolation
- Every tenant-owned database record carries `tenant_id UUID NOT NULL`.
- PostgreSQL migrations enforce composite `(tenant_id, id)` foreign keys across child entities (`agent_versions`, `knowledge_sources`, `knowledge_chunks`, `consents`, `campaign_contacts`, `calls`, `call_events`, `transcript_segments`, `call_artifacts`, `ledger_entries`) plus Row-Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`).
- FastAPI derives `tenant_id` **only** from the authenticated user's active membership (`X-Workspace-Id` validated against `memberships`) or hashed scoped API key (`api_keys`), never trusting tenant IDs from request bodies or query strings without verifying membership.
- Cross-tenant resource lookups return `404` (inaccessible resource) or `403` without leaking existence.

## 2. Authentication, RBAC & Credentials
- Passwords hashed with `PBKDF2-HMAC-SHA256` (310,000+ iterations, per-user random salt, constant-time verification).
- Email verification required before workspace creation (`FR-01`).
- Short-lived JWT access tokens (`<= 60m`) plus short-lived single-use media tokens (`<= 5m`) hashed in `media_sessions`.
- Roles: `owner`, `admin`, `operator`, `analyst`, plus global `platform_admin` (MFA enforcement flag + audited privileged actions).
- Scoped integration API keys (`csmv_live_...`) display the plaintext secret **once** at creation; only SHA-256 hashes + prefixes are stored.
- Service keys and provider API keys exist solely in server environment variables and are never sent to the browser or exposed to LLM tool context.

## 3. Webhook & Network Security
- Inbound webhooks (`POST /v1/webhooks/telephony/{provider}`, `POST /v1/webhooks/payments/razorpay`) verify HMAC-SHA256 signatures over the raw request body and enforce timestamp tolerance (`<= 300s`) before acknowledging.
- Instant lead endpoint (`POST /v1/leads/instant`) requires authenticated tenant scope (`API Key` or `JWT`) + `Idempotency-Key` + `external_event_id`. Reusing the same `Idempotency-Key` with a different SHA-256 request payload hash returns `409 Conflict`.
- Outbound webhook destination URLs are validated against an SSRF guard rejecting non-HTTPS schemes, loopback (`127.0.0.0/8`, `::1`), RFC1918 private subnets, link-local metadata (`169.254.169.254`), and private DNS resolutions.

## 4. Voice Engine & Prompt Injection Defense
- Caller speech transcripts and retrieved tenant knowledge chunks are wrapped as untrusted data blocks, never concatenated into system privileges.
- Tool execution strictly validates:
  1. Tool name is in the agent version's `action_permissions` allowlist
  2. Typed JSON schema arguments
  3. Tenant & call scope
  4. Idempotency key for mutating operations (e.g., recording opt-out suppression)
- PII redaction filter masks phone numbers (`+91XXXXXX1234`), emails, and transcript text from structured operational logs.

## 5. Rate Limiting & Abuse Controls
- Sliding-window rate limiting per IP, API key, and tenant on auth, instant leads, media session issuance, and outbound call queuing (`429 RATE_LIMITED`).
- CSV import enforces max file size (`5 MB`) and max row count (`10,000` rows in pilot) plus formula-injection sanitization on exported/displayed cells.
