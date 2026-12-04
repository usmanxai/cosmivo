# Cosmivo Architecture Decision Log

## ADR-001: Supabase as Official P0 Backend Data Platform
- **Status**: Accepted
- **Decision**: Standardize relational persistence, `pgvector` knowledge retrieval, authentication (`auth.users -> profiles -> workspace_members`), private object storage (`cosmivo-recordings`, `cosmivo-knowledge`, `cosmivo-imports`), selective live telemetry (`supabase_realtime`), and PostgreSQL durable job queues (`jobs` + `outbox_events`) on **Supabase**.
- **Consequences**: All database schemas and RLS policies live canonically in `supabase/migrations/`. No duplicate custom password database is maintained.

## ADR-002: Decoupled FastAPI Control Plane + Dedicated Python/Pipecat Voice Engine
- **Status**: Accepted
- **Decision**: Keep trusted workspace authorization, compliance dispatch gates, prepaid wallet ledger atomicity, and external secret management inside FastAPI + Python workers, and run real-time audio/STT/LLM/TTS streams in a separate Python + Pipecat-ready runtime (`engine/runtime/pipecat_worker.py`). Do NOT run real-time voice pipelines inside Supabase Edge Functions.
- **Consequences**: Deterministic low-latency duplex voice turns, barge-in cancellation, and zero service-role or provider key exposure to browser clients.

## ADR-003: Dual SQLite Offline Test Parity + Strict Supabase Postgres RLS Migration Contract
- **Status**: Accepted
- **Decision**: Keep SQLAlchemy models compatible with both Supabase PostgreSQL (`psycopg`, `pgvector`) and local SQLite (`VectorOrJson(384)`) so `pytest` executes quickly in offline CI without requiring Docker, while verifying canonical SQL migrations (`0001`, `0002`, `0003`) explicitly for RLS coverage, triggers, storage prefixes, and realtime publications.

## ADR-004: Fail-Closed Dispatch Gate & Prepaid Reservation Ledger
- **Status**: Accepted
- **Decision**: Outbound calls cannot enqueue or dial without passing verified membership, published immutable agent version, voice/language validation, active consent, zero suppression match, workspace calling window, healthy provider status, and atomic `credit_reservations` deduction recorded in append-only `wallet_ledger`.
- **Consequences**: Prevents unauthorized dialing, DND violations, and negative balances during concurrency spikes.

## ADR-005: Recording Off by Default & Safe Operational Logging
- **Status**: Accepted
- **Decision**: Workspace audio recording (`recording_enabled_default`) defaults to `false`, transcripts carry `is_partial` indicators, and structured operational logs scrub phone numbers, email addresses, API tokens, and transcript content.
