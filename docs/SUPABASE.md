# Cosmivo Supabase Platform Guide

Cosmivo uses **Supabase** as its P0 backend data, authentication, storage, vector retrieval, and selective realtime platform while running trusted business logic in **FastAPI**, asynchronous workers over **PostgreSQL**, and real-time voice conversations in a dedicated **Python + Pipecat-ready Voice Engine**.

> **Architectural Boundary:** Real-time voice media pipelines NEVER run inside Supabase Edge Functions. External provider secrets and `SUPABASE_SERVICE_ROLE_KEY` NEVER reach browser clients.

---

## 1. Platform Responsibilities

| Capability | Role in Cosmivo P0 | Notes |
|---|---|---|
| **Supabase PostgreSQL 16** | Primary relational database | 36 tables in `supabase/migrations/0001_init_cosmivo_core.sql` |
| **PostgreSQL `pgvector`** | Knowledge embeddings & cosine search | `knowledge_chunks.embedding` (`vector(384)` HNSW index) |
| **Supabase Auth** | User identity (`auth.users`) | Frontend authenticates via `@supabase/supabase-js`; FastAPI validates Supabase JWT (`HS256` or JWKS) and syncs `profiles` |
| **Row Level Security (RLS)** | Defense-in-depth tenant isolation | Enabled on all 36 `public.*` tables (`0002_rls_and_security.sql`) + `storage.objects` (`0003_storage_and_realtime.sql`) |
| **Supabase Storage** | Private object storage | 3 private buckets (`cosmivo-recordings`, `cosmivo-knowledge`, `cosmivo-imports`); FastAPI issues workspace-verified signed URLs using server-side service role |
| **Supabase Realtime** | Selected live operational telemetry | Publication enabled for `calls`, `call_transcripts`, `call_outcomes`, `campaigns`, `jobs` |
| **Durable Queue & Outbox** | Async P0 background execution | PostgreSQL `jobs` (`SKIP LOCKED`) + `outbox_events` processed by `workers/dispatcher`, `workers/postprocess`, and `workers/webhooks` |

---

## 2. Authentication Modes (`COSMIVO_AUTH_MODE`)

- **`supabase` (default & required in production/staging)**:
  - Frontend signs in/up via `supabase.auth.signInWithPassword` / `signUp` (`apps/web/src/lib/supabase.ts` using `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
  - FastAPI verifies incoming Bearer JWTs in `apps/api/app/core/supabase.py` (`SUPABASE_JWT_SECRET` for `HS256`, `SUPABASE_URL/auth/v1/.well-known/jwks.json` for asymmetric algorithms, or `/auth/v1/user` inspection fallback).
  - User profile rows in `public.profiles` auto-sync from verified claims (`sub`, `email`, `email_verified`, `user_metadata.full_name`).
  - Workspace authorization derives exclusively from `public.workspace_members`.
- **`dev_stub` (local development / automated test fallback only)**:
  - Blocked on startup in `production` / `staging`.
  - Allows offline dev workflows without a remote Supabase Auth tenant while preserving `profiles` / `workspace_members` authorization semantics.

---

## 3. Private Storage Buckets & Path Convention

All objects follow strict workspace prefixing:

```text
<workspace_id>/<resource_id>/<filename>
```

| Bucket | Public | Purpose |
|---|---|---|
| `cosmivo-recordings` | `false` | Call recordings (when explicitly enabled for workspace; recording is OFF by default) |
| `cosmivo-knowledge` | `false` | Uploaded knowledge source assets |
| `cosmivo-imports` | `false` | Contact CSV import files |

FastAPI brokers private object uploads and time-limited signed URLs server-side via `apps/api/app/services/storage.py` using `SUPABASE_SERVICE_ROLE_KEY`. When `COSMIVO_STORAGE_MODE=local` is active offline, `apps/api/app/routers/storage.py` (`GET /v1/storage/signed`) serves HMAC-signed local workspace assets cleanly.

---

## 4. Realtime Subscriptions

`supabase/migrations/0003_storage_and_realtime.sql` publishes changes only on operational tables needed by the dashboard:
- `public.calls`
- `public.call_transcripts`
- `public.call_outcomes`
- `public.campaigns`
- `public.jobs`

Frontend helper `subscribeWorkspaceTableRealtime` (`apps/web/src/lib/supabase.ts`) filters Postgres CDC events by `workspace_id=eq.<workspace_id>` under RLS using the public anon client.
