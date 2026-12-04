# Cosmivo — Multilingual AI Voice Platform (P0)

**Cosmivo** is an outbound-first AI calling SaaS platform built for Indian multilingual business workflows (**English (`en-IN`)**, **Hindi (`hi-IN`)**, and **Telugu (`te-IN`)**), powered by **Supabase** (PostgreSQL + `pgvector` + Auth + RLS + Storage + Realtime), a trusted **FastAPI** control plane, **PostgreSQL** durable workers, a decoupled **Python + Pipecat-ready Voice Engine**, and a **Next.js** dashboard.

## Architecture Overview

- `supabase/` — Canonical Supabase config, PostgreSQL 16 + `pgvector` migrations (`0001_init_cosmivo_core.sql`, `0002_rls_and_security.sql`, `0003_storage_and_realtime.sql`), RLS policies across 36 tables, private storage buckets, selective realtime publications, and voice seeds
- `apps/api/` — FastAPI control plane (`/v1` & `/api/v1`): Supabase JWT verification, `workspace_members` authorization, mandatory pre-dial dispatch gate, prepaid credit reservations & atomic settlement, signed storage broker, and webhooks
- `engine/` — Dedicated Python + Pipecat-ready low-latency voice conversation runtime (`pipeline/`, `providers/`, `runtime/`, `tools/`, `adapters/`) — real-time voice never executes inside Supabase Edge Functions
- `workers/` — Durable PostgreSQL `jobs` (`SKIP LOCKED`) and `outbox_events` workers (`dispatcher/`, `postprocess/`, `webhooks/`)
- `packages/` — Shared catalog & schemas (`database/`, `types/`, `ui/`)
- `apps/web/` — Next.js frontend with Supabase Auth & selective Realtime subscriptions using public anon credentials only (never `SUPABASE_SERVICE_ROLE_KEY`)
- `docs/` — [Architecture](docs/ARCHITECTURE.md), [Database](docs/DATABASE.md), [Supabase Guide](docs/SUPABASE.md), [Security](docs/SECURITY.md), [Providers](docs/PROVIDERS.md), [Setup](docs/SETUP.md), [Requirements Matrix](docs/REQUIREMENTS_MATRIX.md)
