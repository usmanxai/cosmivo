# Cosmivo System Architecture

## 1. Architectural Pattern (PRD Section 07)

Cosmivo uses a **modular monolith** for the P0 pilot with clear runtime separation between:
1. **`apps/web`** — Next.js (App Router, TypeScript, Tailwind CSS) serving the marketing landing page, authentication flows, onboarding, operator dashboard, AI Employee Studio, browser voice test panel, calling/campaigns/contacts/knowledge/ledger screens, and restricted Platform Admin console.
2. **`apps/api`** — FastAPI REST + WebSocket control plane handling tenant derivation, RBAC authorization, agent versioning, contact/consent/suppression management, mandatory dispatch gate, wallet reservations/settlement, webhooks, and browser media session authentication.
3. **`engine/`** — Real-time conversational voice pipeline and provider-agnostic adapters:
   - `engine/adapters/`: Abstract contracts (`SpeechToTextProvider`, `LLMProvider`, `TextToSpeechProvider`, `TelephonyProvider`, `VoicePipelineRuntime`) plus development/mock adapters and configurable production adapter stubs (Sarvam, Deepgram, Gemini, OpenAI, Exotel/licensed telephony).
   - `engine/pipeline/`: Audio session loop, turn management, barge-in cancellation with turn IDs, latency instrumentation (`speech_detected_at`, `transcription_completed_at`, `llm_started_at`, `first_llm_token_at`, `tts_started_at`, `first_audio_response_at`), prompt injection framing, and post-call summary/structured extraction validator.
   - `engine/tools/`: Typed tool registry with tenant scope, allowlist enforcement, idempotency keys, and opt-out detection/execution.
4. **`workers/`** — Durable PostgreSQL-backed background workers (`SELECT FOR UPDATE SKIP LOCKED` lease model):
   - `workers/dispatch/`: Campaign & instant-lead call dispatching through the Mandatory Dispatch Gate and wallet pre-authorization.
   - `workers/postprocess/`: Asynchronous summary generation, structured outcome extraction, schema validation, and review flagging.
   - `workers/webhooks/`: Webhook retry and dead-letter infrastructure (schema/contract ready for P1 outbound CRM delivery).
5. **`db/migrations/`** — Authoritative PostgreSQL + `pgvector` + Row Level Security (RLS) SQL migrations enforcing tenant ownership via `tenant_id` and composite `(tenant_id, id)` foreign keys.
6. **`packages/`** — Shared contracts (`packages/types`) and design tokens (`packages/ui`).

## 2. Core Domain Abstraction

```
Workspace (Tenant)
  └── AI Employee (Agent)
        └── Immutable Published Version (AgentVersion, SHA-256 config hash)
              └── Deployment (Browser Test Session | Instant Lead | Campaign | Single Approved Call)
                    └── Conversation (Call, monotonic transport state + independent post-processing state)
                          └── Outcome (Disposition taxonomy + validated structured extraction JSON)
                                └── Action (Opt-out suppression | Allowlisted tool execution)
```

## 3. Logical Data Flow

1. **Browser Voice Test (FR-04)**:
   - Operator clicks "Start Test" → `POST /v1/agents/{id}/test-sessions` validates tenant membership, active agent version (or latest draft explicitly tagged `test_draft`, never altering published version history), and language/voice compatibility.
   - API issues a **short-lived single-use media token** (hashed at rest) bound to `session_id` and `direction = 'browser_test'`.
   - Browser connects to `WS /v1/media/{session_id}?token=...`.
   - Engine enforces **strict PSTN isolation**: browser test sessions cannot invoke `TelephonyProvider.dial()` and create zero billable PSTN ledger debits.
2. **Approved Outbound / Instant Lead / Campaign Dispatch (FR-11, FR-12, FR-14)**:
   - Inbound request or CSV launch enqueues a durable job (`jobs` table with `dedupe_key`) and validates payload/idempotency (`idempotency_records`).
   - Dispatch worker claims leased job (`SELECT FOR UPDATE SKIP LOCKED` on Postgres; atomic compare-and-lease in SQLite local mode).
   - **Mandatory Dispatch Gate** checks fail-closed:
     1. Tenant active (`status == 'active'`) & business verified
     2. Agent has a published immutable `agent_version_id`
     3. Approved outbound phone number / channel healthy (or explicit sandbox/dev mode when no live PSTN credentials exist)
     4. Valid, non-revoked consent evidence for `(tenant_id, contact_id)`
     5. No active suppression for `(tenant_id, phone_e164)`
     6. Current IST time inside configured TRAI calling window (09:00–21:00 IST default)
     7. Daily/campaign limits not exceeded
     8. Wallet atomic reservation (`available_paise >= max_call_cost_paise`) under row lock
   - Once reserved, dispatcher persists correlation before calling `TelephonyProvider.dial(...)`.
   - Call transitions monotonically: `queued → reserved → dialing → ringing → connected → completed | busy | no_answer | failed | canceled | blocked`.
   - Terminal webhook / session completion triggers:
     1. Exact ledger settlement (connected seconds pro-rata rounded to nearest paise; unconnected calls charge 0 paise and release full reservation).
     2. Asynchronous post-processing job (`postprocess_call`) generating summary, disposition taxonomy, and schema-validated extraction (flagging `review_required` if required fields missing or invalid).

## 4. Database Strategy (Local Dev vs Production PostgreSQL)

- **Authoritative Schema**: `db/migrations/0001_init_core.sql` and `db/migrations/0002_rls_and_ledger_guards.sql` define the full Supabase/PostgreSQL 16 schema with `pgvector`, `CHECK` constraints, `SELECT FOR UPDATE SKIP LOCKED`, composite `(tenant_id, id)` foreign keys, immutable ledger triggers, and RLS policies.
- **Runtime Application ORM**: SQLAlchemy 2.x maps all tables with typed models and supports both:
  - `postgresql+psycopg://...` (production/Supabase/Docker Postgres)
  - `sqlite:///...` (local Windows development & CI unit/integration runs without requiring Docker/Postgres locally, while preserving tenant checks, foreign keys, optimistic/row locking semantics, and identical schema contracts).
- Note: Application-layer authorization and tenant scoping are **always enforced** regardless of whether PostgreSQL RLS is active (defense-in-depth per PRD Section 07).
