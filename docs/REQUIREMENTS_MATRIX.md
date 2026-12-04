# Cosmivo Requirements Matrix (PRD V2.0)

Traceability matrix mapping Cosmivo PRD V2.0 requirements to implementation modules, Supabase PostgreSQL entities (`supabase/migrations/0001_init_cosmivo_core.sql`), FastAPI routes (`/v1` & `/api/v1`), Next.js screens, and automated tests.

> **Legend:** `Verified (Automated)` · `Implemented (Dev/Local)` · `Deferred (P1/P2)`

## 1. Functional Requirements — Studio (PRD Section 03)

| ID | Phase | Requirement | Implementation Module | Database Entity | API Endpoint | UI Screen | Test Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| FR-01 | P0 | Supabase Auth authentication & workspace creation | `apps/api/app/core/supabase.py`, `routers/auth.py`, `workspaces.py` | `auth.users`, `profiles`, `workspaces`, `workspace_members` | `GET /v1/auth/me`, `POST /v1/workspaces` | `/signup`, `/login`, `/onboarding` | `tests/integration/test_auth_workspaces.py` | Verified (Automated) |
| FR-02 | P0 | Agent CRUD: name, purpose, greeting, language, prompt, voice, limits, fallback | `apps/api/app/services/agents.py`, `routers/agents.py` | `agents`, `agent_versions` | `GET/POST /v1/agents`, `GET/PATCH /v1/agents/{id}` | `/agents`, `/agents/[id]` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-03 | P0 | Publish immutable agent versions; archive agents; rollback creates new publication | `apps/api/app/services/agents.py` | `agents`, `agent_versions` | `POST /v1/agents/{id}/publish`, `/archive`, `/rollback` | `/agents/[id]` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-04 | P0 | Browser microphone test with streaming audio and transcript; never dials PSTN | `apps/api/app/routers/media.py`, `engine/runtime/pipecat_worker.py` | `voice_sessions`, `calls`, `call_transcripts`, `call_messages` | `POST /v1/agents/{id}/test-sessions`, `WS /v1/media/{session_id}` | `/agents/[id]` (`BrowserVoiceTestPanel`) | `tests/integration/test_e2e_pilot_journeys.py`, `tests/voice_qa/test_multilingual_voice_qa.py` | Verified (Automated) |
| FR-05 | P0 | Knowledge base with workspace-scoped retrieval & `pgvector` support; grounded answers | `apps/api/app/services/knowledge.py`, `routers/knowledge.py` | `knowledge_sources`, `agent_knowledge_sources`, `knowledge_chunks` | `GET/POST /v1/knowledge-sources`, `PATCH/DELETE /v1/knowledge-sources/{id}` | `/knowledge`, `/agents/[id]` | `tests/security/test_security_suite.py`, `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-06 | P0 | Voice presets and language selection (`en-IN`, `hi-IN`, `te-IN`); reject unsupported pair | `apps/api/app/services/agents.py`, `routers/voices.py` | `voices` | `GET /v1/voices` | `/agents`, `/agents/[id]` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-07 | P0 | Structured outcome schema with required fields & types; invalid extraction marked for review | `engine/pipeline/extraction.py`, `workers/postprocess/worker.py` | `agent_versions`, `call_outcomes` | `GET /v1/calls/{id}` | `/agents/[id]`, `/calls/[id]` | `tests/unit/test_core_domain.py`, `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-08 | P1 | Documents, URL ingestion, retrieval status, source deletion (`cosmivo-knowledge` bucket ready) | Deferred to P1 (`services/storage.py` ready) | `knowledge_sources`, `knowledge_chunks` | Storage upload/signed URL ready; full doc parser P1 | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-09 | P2 | Caller memory with consent, TTL, editable facts | Deferred to P2 | — | Deferred (P2) | Hidden in P0 | — | Deferred (P1/P2) |
| FR-10 | P1 | Approved action templates and human handoff | Deferred to P1 (`engine/tools/registry.py` allowlist ready) | `agent_versions` | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |

## 2. Functional Requirements — Calling (PRD Section 04)

| ID | Phase | Requirement | Implementation Module | Database Entity | API Endpoint | UI Screen | Test Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| FR-11 | P0 | Approved outbound single call with E.164 number; mandatory dispatch gate | `apps/api/app/services/dispatch_gate.py`, `routers/calls.py` | `calls`, `jobs`, `phone_numbers`, `contact_consents`, `suppression_entries`, `wallets`, `credit_reservations` | `POST /v1/calls` | `/calls` | `tests/integration/test_dispatch_gate_and_retries.py` | Verified (Automated) |
| FR-12 | P0 | Instant lead webhook with external event ID & `Idempotency-Key` | `apps/api/app/routers/calls.py`, `services/idempotency.py` | `lead_events`, `idempotency_records`, `contacts`, `contact_consents`, `jobs` | `POST /v1/leads/instant` | `/instant-leads` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-13 | P0 | CSV import with field mapping, E.164 validation, duplicate & suppression exclusion | `apps/api/app/services/campaigns.py`, `contacts.py` | `imports`, `contacts`, `campaigns`, `campaign_contacts` | `POST /v1/contacts/import`, `POST /v1/campaigns/{id}/contacts` | `/contacts`, `/campaigns` | `tests/unit/test_core_domain.py`, `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-14 | P0 | Campaign schedule, pause, resume and cancel (cancel releases queued reservations) | `apps/api/app/services/campaigns.py`, `routers/campaigns.py` | `campaigns`, `campaign_contacts`, `jobs`, `wallets`, `credit_reservations` | `POST /v1/campaigns`, `POST /v1/campaigns/{id}/{action}` | `/campaigns`, `/campaigns/[id]` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-15 | P0 | Retry policy for busy/no answer only, within consent limits | `workers/dispatcher/worker.py` | `campaigns`, `campaign_contacts`, `calls` | `POST /v1/campaigns` | `/campaigns/[id]` | `tests/integration/test_dispatch_gate_and_retries.py` | Verified (Automated) |
| FR-16 | P0 | Call status and failure reason from provider events; monotonic state matrix | `apps/api/app/services/call_state.py`, `routers/calls.py` | `calls`, `call_events`, `outbox_events` | `POST /v1/webhooks/telephony/{provider}` | `/calls`, `/calls/[id]` | `tests/unit/test_core_domain.py`, `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-17 | P0 | Opt-out during call and manual suppression; blocks future queued calls | `apps/api/app/services/contacts.py`, `routers/calls.py` | `suppression_entries`, `contact_consents`, `campaign_contacts`, `jobs` | `POST /v1/suppressions`, `POST /v1/calls/{id}/opt-out` | `/contacts`, `/calls/[id]` | `tests/integration/test_e2e_pilot_journeys.py`, `tests/voice_qa/test_multilingual_voice_qa.py` | Verified (Automated) |
| FR-18 | P1 | Inbound number assignment and routing | Deferred to P1 | `phone_numbers` | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-19 | P1 | Transfer to verified human destination | Deferred to P1 | `calls` | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-20 | P2 | Concurrent channels & configurable provider routing | Deferred to P2 | — | Deferred (P2) | Hidden in P0 | — | Deferred (P1/P2) |

## 3. Functional Requirements — Data & Insights (PRD Section 05)

| ID | Phase | Requirement | Implementation Module | Database Entity | API Endpoint | UI Screen | Test Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| FR-21 | P0 | Contacts with normalized E.164 number, source, consent evidence, custom fields | `apps/api/app/services/contacts.py`, `routers/contacts.py` | `contacts`, `contact_consents` | `GET/POST /v1/contacts`, `POST /v1/contacts/{id}/consents` | `/contacts` | `tests/unit/test_core_domain.py` | Verified (Automated) |
| FR-22 | P0 | Call detail: timestamps, duration, disposition, transcript (partial labeled; recording off by default) | `apps/api/app/routers/calls.py` | `calls`, `call_transcripts`, `call_messages`, `call_outcomes`, `call_events` | `GET /v1/calls`, `GET /v1/calls/{id}` | `/calls`, `/calls/[id]` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-23 | P0 | Post-call summary and structured extraction with async retries & review flag | `workers/postprocess/worker.py`, `engine/pipeline/extraction.py` | `call_outcomes`, `jobs`, `outbox_events` | `GET /v1/calls/{id}` | `/calls/[id]` | `tests/unit/test_core_domain.py`, `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-24 | P0 | Basic dashboard: calls, connected minutes, outcomes, spend matching records & ledger | `apps/api/app/routers/billing.py` | `calls`, `wallet_ledger`, `usage_records`, `call_outcomes` | `GET /v1/analytics/overview` | `/dashboard` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-25 | P1 | CSV export and filtered analytics | Deferred to P1 | — | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-26 | P1 | Recording playback via expiring signed URL | Storage bucket & signed read handler ready (`services/storage.py`); full playback P1 | `call_outcomes`, `storage.objects` (`cosmivo-recordings`) | `GET /v1/storage/signed` (local fallback) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-27 | P1 | Outbound result webhook and CRM mapping | Worker + outbox ready (`workers/webhooks/worker.py`) | `integrations`, `webhook_deliveries`, `outbox_events` | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-28 | P1 | Contact access, correction, deletion, retention workflows | Deferred to P1 | `contacts` | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-29 | P2 | Quality scoring and campaign comparison | Deferred to P2 | — | Deferred (P2) | Hidden in P0 | — | Deferred (P1/P2) |

## 4. Functional Requirements — Billing & Admin (PRD Section 06)

| ID | Phase | Requirement | Implementation Module | Database Entity | API Endpoint | UI Screen | Test Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| FR-30 | P0 | Prepaid wallet with manual verified credit grants, immutable ledger & audit event | `apps/api/app/services/billing.py`, `routers/admin.py` | `wallets`, `wallet_ledger`, `audit_logs` | `GET /v1/wallet`, `GET /v1/ledger`, `POST /v1/admin/workspaces/{id}/wallet-adjustments` | `/usage`, `/admin` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-31 | P0 | Reserve maximum call cost before dialing; settle actual usage atomically; release unused | `apps/api/app/services/billing.py` | `wallets`, `wallet_ledger`, `credit_reservations` | `workers/dispatcher/worker.py`, `routers/calls.py` | `/usage` | `tests/integration/test_e2e_pilot_journeys.py`, `tests/integration/test_dispatch_gate_and_retries.py` | Verified (Automated) |
| FR-32 | P0 | Rate snapshot & connected duration calculation (pro-rata seconds rounded to nearest paise; idempotent replay) | `apps/api/app/services/billing.py` | `calls`, `rate_snapshots`, `usage_records`, `wallet_ledger` | `GET /v1/calls/{id}`, `GET /v1/ledger` | `/calls/[id]`, `/usage` | `tests/unit/test_core_domain.py`, `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-33 | P0 | Platform admin: workspace suspension, spend limits, provider health, audited privileged actions | `apps/api/app/routers/admin.py` | `workspaces`, `audit_logs`, `jobs`, `wallets` | `GET /v1/admin/workspaces`, `/suspend`, `/provider-health`, `/audit-logs` | `/admin` | `tests/security/test_security_suite.py`, `tests/integration/test_dispatch_gate_and_retries.py` | Verified (Automated) |
| FR-34 | P1 | Razorpay order, payment verification & refund workflow | Deferred to P1 (`501 P1_FEATURE_UNAVAILABLE` + webhook signature guard) | `payments` | `POST /v1/payments/orders`, `POST /v1/webhooks/payments/razorpay` | `/usage` (P1 badge) | `tests/integration/test_e2e_pilot_journeys.py` | Deferred (P1/P2) |
| FR-35 | P1 | Number/channel add-ons & invoices | Deferred to P1 | `phone_numbers` | Deferred (P1) | Marked P1 Unavailable | — | Deferred (P1/P2) |
| FR-36 | P1 | Invitations and granular roles | Deferred to P1 (role matrix enforced in P0) | `workspace_members` | Deferred (P1) | `/settings` | `tests/security/test_security_suite.py` | Deferred (P1/P2) |
| FR-37 | P1/P0-Support | API keys with scopes, expiry, revocation (hashed secret; supports P0 Instant Lead webhook auth) | `apps/api/app/routers/settings.py`, `core/deps.py` | `api_keys`, `audit_logs` | `GET/POST /v1/settings/api-keys`, `DELETE /v1/settings/api-keys/{id}` | `/settings`, `/instant-leads` | `tests/integration/test_e2e_pilot_journeys.py` | Verified (Automated) |
| FR-38 | P2 | Managed service operations and enterprise controls | Deferred to P2 | — | Deferred (P2) | Hidden in P0 | — | Deferred (P1/P2) |

## 5. Non-Functional, Security, Compliance & Release Gates (PRD Sections 13–19)

| Control / Gate | Requirement | Module / Deliverable | Verification | Status |
|---|---|---|---|---|
| SEC-01 | Universal tenant isolation via Supabase RLS (`0002_rls_and_security.sql`), composite FKs, and `workspace_members` derivation | `supabase/migrations/`, `apps/api/app/core/deps.py` | `tests/security/test_supabase_rls_and_auth.py`, `tests/security/test_security_suite.py`, `tests/integration/test_auth_workspaces.py` | Verified (Automated) |
| SEC-02 | Safe operational logging (redact phones & transcripts; structured JSON logs) | `apps/api/app/core/logging.py` | `tests/security/test_log_redaction.py` | Verified (Automated) |
| SEC-03 | Webhook HMAC-SHA256 verification, replay window, idempotency conflict (`409`), SSRF validation | `apps/api/app/core/security.py` | `tests/security/test_security_suite.py` | Verified (Automated) |
| SEC-04 | Prompt injection defense & tool allowlist validation; untrusted retrieved content wrapping | `engine/pipeline/prompt_guard.py`, `engine/tools/registry.py` | `tests/security/test_security_suite.py` | Verified (Automated) |
| COMP-01 | Mandatory Dispatch Gate (fail closed on missing consent, suppression, calling window, suspended workspace, insufficient credits, unhealthy provider) | `apps/api/app/services/dispatch_gate.py` | `tests/integration/test_dispatch_gate_and_retries.py` | Verified (Automated) |
| COMP-02 | Recording default OFF; private Storage buckets & retention metadata (30d/90d/30d/7d) | `apps/api/app/routers/workspaces.py`, `supabase/migrations/0003_storage_and_realtime.sql` | `tests/integration/test_auth_workspaces.py` | Verified (Automated) |
| QA-VOICE | 20 scripted conversations per launch language (`en-IN`, `hi-IN`, `te-IN`), barge-in, silence, opt-out, provider failure | `tests/voice_qa/test_multilingual_voice_qa.py` | `pytest tests/voice_qa` | Verified (Automated) |
| G1–G6 | Release Gates checklist & audit report | `docs/RELEASE_GATES.md` | Release gate checklist & CI | Implemented (Dev/Local) |
