# Cosmivo System Architecture

Cosmivo is an outbound-first AI calling SaaS platform built for Indian multilingual workflows (`en-IN`, `hi-IN`, `te-IN`). It enforces a Supabase-backed multi-tenant control plane, mandatory pre-dial compliance checks, atomic prepaid wallet reservations, and a separated low-latency Python voice runtime.

---

## 1. High-Level Topology

```text
                        COSMIVO

                ┌────────────────────┐
                │   Next.js Client   │
                │ Dashboard / Admin  │
                └─────────┬──────────┘
                          │
                 Supabase Auth (JWT)
                          │
                          ▼
                 ┌──────────────────┐
                 │     FastAPI      │
                 │  Control Plane   │
                 └────────┬─────────┘
                          │
              ┌───────────┼────────────┐
              │           │            │
              ▼           ▼            ▼
        PostgreSQL     Storage      Job Queue
        + pgvector     Private      PostgreSQL
              │                         │
              │                         ▼
              │                    Workers
              │               (dispatcher,
              │                postprocess,
              │                webhooks)
              │                         │
              │                         ▼
              │                  Telephony Adapter
              │                         ↕
              │                  Cosmivo Engine
              │                 (Python + Pipecat)
              │                         │
              │             ┌───────────┼───────────┐
              │             ▼           ▼           ▼
              │            STT         LLM         TTS
              │
              └──── Supabase Realtime (calls, transcripts,
                    outcomes, campaigns, jobs)
```

---

## 2. Repository Layout

| Directory | Responsibility |
|---|---|
| `supabase/` | Canonical `config.toml`, SQL migrations (`0001_init_cosmivo_core.sql`, `0002_rls_and_security.sql`, `0003_storage_and_realtime.sql`), and `seed.sql` |
| `apps/api/` | FastAPI trusted control plane (`/v1/*` and `/api/v1/*`): Supabase JWT validation, workspace RBAC, dispatch gate, prepaid billing ledger, CSV imports, storage signed URLs, webhooks |
| `apps/web/` | Next.js App Router dashboard, public AI calling showcase & browser test UI, Supabase Auth + Realtime client (`NEXT_PUBLIC_SUPABASE_ANON_KEY` only) |
| `engine/` | Dedicated low-latency voice runtime (`pipeline/`, `providers/`, `runtime/pipecat_worker.py`, `tools/`, `adapters/`) decoupled from Supabase Edge Functions |
| `workers/` | Durable PostgreSQL queue consumers: `dispatcher/`, `postprocess/`, `webhooks/` (`workers/runner.py`) |
| `packages/` | Shared cross-stack contracts: `types/` (TypeScript types), `database/` (canonical table, bucket & realtime catalog in Python + TS), `ui/` (theme & typography tokens) |
| `docs/` | Architecture, database, Supabase, security, provider, setup, and release documentation |

---

## 3. Core Data & Control Flows

1. **Identity & Workspace Authorization**:
   Users sign up / sign in through Supabase Auth (`auth.users`). FastAPI validates bearer JWTs and auto-syncs `profiles`, resolving tenant access strictly through `workspace_members -> workspaces`.
2. **Pre-Dial Compliance Dispatch Gate (`apps/api/app/services/dispatch_gate.py`)**:
   Every outbound call (`POST /v1/calls`, Instant Lead webhook, or campaign dispatch) must pass: verified email -> active workspace -> published agent version -> valid voice/locale pair -> active consent -> not in `suppression_entries` -> calling window (`09:00–21:00` local timezone) -> configured telephony provider -> sufficient prepaid `wallets.balance_paise` reservation -> atomic `credit_reservations` + `wallet_ledger` hold -> enqueue durable `jobs` row.
3. **Voice Conversation Execution (`engine/runtime/pipecat_worker.py` & `engine/pipeline/runtime.py`)**:
   Browser WebSocket test sessions (`/v1/media/{session_id}`) never dial PSTN. Real-time turns stream partial/final transcripts (`call_transcripts`), run prompt-injection wrapping (`engine/pipeline/prompt_guard.py`), enforce tool allowlists (`engine/tools/registry.py`), support barge-in interruption, and trigger in-call opt-out (`POST /v1/calls/{id}/opt-out`).
4. **Post-Call Settlement & Extraction (`workers/postprocess/worker.py`)**:
   Terminal call events enqueue `postprocess` and `billing` settle jobs: atomic ledger settlement based on connected duration (`rate_snapshots`), credit reservation release of unused hold, structured outcome validation (`call_outcomes` flagged `needs_review` on invalid schema), and `outbox_events` publication for webhook delivery.
