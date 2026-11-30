# Cosmivo Architecture Decision Records (ADRs)

## ADR-001: Modular Monolith with Durable PostgreSQL Job Queue
- **Decision**: Implement a modular monolith (`apps/web`, `apps/api`, `engine`, `workers`) using the database as the durable outbox/job queue (`jobs` table with `SELECT FOR UPDATE SKIP LOCKED` and lease timeouts) rather than introducing Redis/Celery in P0.
- **PRD Alignment**: PRD Section 07 ("Use a modular monolith for the pilot... Use transactional outbox and leased jobs instead of Redis initially").
- **Tradeoff**: Simpler deployment and zero extra broker infrastructure in pilot; easily replaceable behind worker interfaces at P2 scale.

## ADR-002: Brand & Visual System Reconciliation (Green + Beige Identity)
- **Context**: PRD Section 15 (p. 16) listed an earlier Electric Lime (`#C9FF38`) / Carbon Black (`#111111`) theme, whereas the official attached logo (`cosmivo-logo.png`, `#022F16` + `#368601`), the PRD document's own styling, and the Master Execution Instruction explicitly require the **official green + beige identity**: Deep Forest Green (`#173F32`), Primary Green (`#2F6B4F`), Sage Green (`#61766B`), Warm Beige (`#F3E6D2`), with off-white (`#F6F5EF` / `#FFFFFF`) and near-black (`#111111`) used strictly as functional neutrals for WCAG 2.2 AA accessibility.
- **Decision**: Follow the official Green + Beige visual system throughout `apps/web` while retaining `Space Grotesk` (headings) and `Geist` / `Inter` clean sans-serif (UI) and `JetBrains Mono` (transcripts/IDs/metrics) from PRD Section 15. Never recolor, redraw, or modify the official `cosmivo-logo.png` asset; always render it on light surfaces (`#FFFFFF`, `#F6F5EF`, `#F3E6D2`) so the `#022F16` wordmark maintains crisp contrast.

## ADR-003: Dual-Target Persistence (Authoritative Postgres SQL + Local Dev SQLite Fallback)
- **Context**: Target runtime is Supabase PostgreSQL 16 + `pgvector` + RLS (`db/migrations/`). The local build environment on Windows does not currently run Docker or PostgreSQL locally.
- **Decision**: Maintain `db/migrations/*.sql` as the authoritative PostgreSQL schema (with composite `(tenant_id, id)` FKs, RLS policies, `pgvector`, and append-only ledger triggers), and implement the Python control plane via SQLAlchemy 2.0 supporting both `postgresql+psycopg` and local `sqlite` for reproducible local development and automated test suites. Application-layer tenant scoping is mandatory in every query regardless of database engine.

## ADR-004: Strict Browser Voice Test Isolation
- **Decision**: Browser microphone testing uses `POST /v1/agents/{id}/test-sessions` and `WS /v1/media/{session_id}` with short-lived single-use credentials (`session_type = 'browser_test'`). Browser tests record `direction = 'browser_test'` calls for operator transcript/outcome review, **never** invoke `TelephonyProvider.dial()`, and **never** reserve or debit PSTN wallet credits.

## ADR-005: Integer Paise Wallet Ledger & Atomic Reserve/Settle
- **Decision**: All monetary values are stored as signed/nonnegative `BIGINT` integers in Indian paise (`1 INR = 100 paise`). Floating-point currency math is prohibited. Calls pre-reserve `max_duration_seconds * rate_per_minute_paise / 60` (rounded up) atomically before dialing and settle pro-rata connected seconds rounded to nearest paise (`round_half_up`), releasing unused reservation in the same transaction with a unique `idempotency_key`. Unconnected calls (`busy`, `no_answer`, `failed`, `canceled`, `blocked`) settle at `0 paise` and release 100% of the reserved amount.

## ADR-006: Fail-Closed Mandatory Dispatch Gate & Default Recording Off
- **Decision**: Every outbound call (single, instant lead, or campaign contact) passes through `DispatchGateService.evaluate(...)` which fails closed if tenant is suspended, business identity is unverified, agent has no published version, consent is missing/revoked, number is suppressed, time is outside TRAI calling window (`09:00–21:00 Asia/Kolkata`), wallet reservation fails, or provider health/live-PSTN authorization is disabled. Call recording defaults to `false` (`off`) per PRD Section 20.
