# Cosmivo Security & Multi-Tenant Threat Model

This document captures the security controls implemented across Supabase, FastAPI, Workers, the Python Voice Engine, and Next.js.

---

## 1. Universal Tenant Isolation & Supabase RLS

- **Schema enforcement**: Every tenant-owned table (`36` public tables in `supabase/migrations/0001_init_cosmivo_core.sql`) carries `workspace_id` and composite `(workspace_id, id)` foreign keys where relationships cross entities.
- **Row Level Security (`0002_rls_and_security.sql`)**:
  - `ENABLE ROW LEVEL SECURITY` on all `36` public tables (`profiles`, `workspaces`, `workspace_members`, `voices`, `agents`, `agent_versions`, `knowledge_sources`, `agent_knowledge_sources`, `knowledge_chunks`, `contacts`, `contact_consents`, `suppression_entries`, `phone_numbers`, `rate_snapshots`, `campaigns`, `campaign_contacts`, `imports`, `calls`, `call_events`, `call_messages`, `call_transcripts`, `call_outcomes`, `voice_sessions`, `lead_events`, `wallets`, `wallet_ledger`, `credit_reservations`, `usage_records`, `payments`, `jobs`, `outbox_events`, `integrations`, `webhook_deliveries`, `api_keys`, `audit_logs`, `idempotency_records`).
  - Authorization flows strictly through `auth.uid() -> cosmivo_current_user_id() -> workspace_members -> workspace_id -> resource` (`cosmivo_is_workspace_member(workspace_id, required_roles)`).
- **Control-Plane Membership Verification (`apps/api/app/core/deps.py`)**:
  - Knowing an arbitrary valid resource UUID (e.g. `GET /api/v1/agents/{workspace_b_agent_id}`) is rejected with `403` / `404` when the caller lacks membership in that workspace.
  - Platform admin endpoints require `require_platform_admin` using configured operator emails (`COSMIVO_PLATFORM_ADMIN_EMAILS`).

---

## 2. Credential & Key Segregation

- **No password database**: Cosmivo stores zero passwords (`password_hash` does not exist in `profiles` or any `public.*` table). Authentication delegates to Supabase Auth (`auth.users`).
- **No `SUPABASE_SERVICE_ROLE_KEY` in browser**: Browser code (`apps/web/src/lib/supabase.ts`) initializes only with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Production startup rejects unsafe dev flags (`COSMIVO_AUTH_MODE=dev_stub`, insecure `COSMIVO_JWT_SECRET`, or live PSTN without Exotel secrets).
- **Server-side provider keys**: Speech/LLM/Telephony API keys (`SARVAM_API_KEY`, `DEEPGRAM_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `EXOTEL_*`) remain solely in FastAPI, Engine, and Worker environments.
- **Scoped API keys (`api_keys`)**: Stored only as `SHA-256` hashes with explicit scopes, optional expiration, and instant revocation.

---

## 3. Private Storage & Signed Access

- Private buckets (`cosmivo-recordings`, `cosmivo-knowledge`, `cosmivo-imports`) enforce `public = FALSE` and `storage.objects` RLS requiring UUID-prefixed keys (`<workspace_id>/<resource_id>/<filename>`) matching workspace membership.
- Private object uploads and short-lived signed read URLs are brokered strictly server-side through FastAPI after verifying workspace membership (`apps/api/app/services/storage.py`, with offline HMAC fallback at `GET /v1/storage/signed` in `apps/api/app/routers/storage.py`).

---

## 4. Webhook, SSRF, Prompt Injection & Logging Controls

- **Webhook Integrity & Replay Protection**: Instant-lead and telephony webhooks validate HMAC-SHA256 signatures and timestamp windows (`apps/api/app/core/security.py`). Duplicate requests with mismatched payloads fail with `409 IDEMPOTENCY_CONFLICT`.
- **SSRF Guard**: Outbound integration/webhook URLs disallow localhost, loopback, link-local metadata IPs (`169.254.169.254`), and private RFC-1918 ranges.
- **AI Engine Grounding & Tool Guardrails**: Retrieved knowledge is fenced as untrusted data (`engine/pipeline/prompt_guard.py`), and runtime tools validate against workspace-authorized allowlists (`engine/tools/registry.py`).
- **PII Log Redaction (`apps/api/app/core/logging.py`)**: Phone numbers, email addresses, API key prefixes, and transcript payloads are scrubbed before structured logging.
- **Append-Only Audit & Ledger Immutability**: PostgreSQL triggers (`cosmivo_prevent_mutation()`) prevent `UPDATE` / `DELETE` on `wallet_ledger`, `audit_logs`, `agent_versions`, `rate_snapshots`, and `usage_records`.
