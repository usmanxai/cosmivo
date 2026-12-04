# Cosmivo Database Design (Supabase PostgreSQL 16 + pgvector)

Cosmivo uses **Supabase PostgreSQL 16** with `pgvector` as its canonical relational and vector store, mirrored in SQLAlchemy ORM models (`apps/api/app/db/models.py`) with a local SQLite compatibility mode for offline automated unit/integration tests.

Canonical SQL migrations live in [`supabase/migrations/`](../supabase/migrations/):

- `0001_init_cosmivo_core.sql` — Schema, `pgvector` (`vector(384)`) index, composite tenant foreign keys, triggers, and standalone `auth.users` / `auth.uid()` compatibility shims
- `0002_rls_and_security.sql` — Row Level Security across all 36 `public.*` tables and append-only immutability triggers
- `0003_storage_and_realtime.sql` — Private Storage buckets (`cosmivo-recordings`, `cosmivo-knowledge`, `cosmivo-imports`), Storage object RLS, and `supabase_realtime` publications
- `supabase/seed.sql` — P0 Indian multilingual voice catalog (`en-IN`, `hi-IN`, `te-IN`)

---

## 1. Universal Tenant Isolation Rule

Every workspace-owned resource resolves explicitly to `workspace_id` and enforces relational composite foreign keys (`(workspace_id, id)`) alongside PostgreSQL RLS policies. Knowledge of a valid UUID never grants access unless the authenticated user holds an active row in `workspace_members` for that `workspace_id` (and satisfies any required role check).

---

## 2. Schema Domains (36 Public Tables)

### Identity (`auth.users -> profiles -> workspace_members -> workspaces`)
| Table | Purpose | Notes |
|---|---|---|
| `profiles` | Authenticated user profile (`id` FK -> `auth.users(id)`) | Zero password storage; synced via `cosmivo_handle_auth_user_sync()` trigger |
| `workspaces` | Customer tenant boundary (`status`, calling window, timezone, retention days) | Root of multi-tenant hierarchy |
| `workspace_members` | Role membership (`owner`, `admin`, `operator`, `viewer`) | Sole authorization source for workspace access |

### AI Employees & Grounded Knowledge
| Table | Purpose |
|---|---|
| `voices` | Enabled curated P0 voice catalog (`en-IN`, `hi-IN`, `te-IN`) |
| `agents` | AI employee definitions (`workspace_id`, `published_version_id`, `status`) |
| `agent_versions` | Immutable published snapshots (purpose, greeting, disclosure, prompt, voice, outcome schema) |
| `knowledge_sources` | Verified workspace knowledge sources (inline text and Storage-backed assets) |
| `agent_knowledge_sources` | Explicit mapping binding agents to authorized knowledge sources |
| `knowledge_chunks` | Chunked knowledge text with `vector(384)` embeddings & HNSW cosine index (`pgvector`) |

### Contacts, Consent & Suppression
| Table | Purpose |
|---|---|
| `contacts` | Workspace-scoped contacts with normalized E.164 numbers |
| `contact_consents` | Auditable opt-in / opt-out consent evidence per contact |
| `suppression_entries` | Workspace DND / opt-out entries checked by the Dispatch Gate before every dial |
| `phone_numbers` | Outbound / workspace telephony caller IDs |

### Instant Leads & Campaigns
| Table | Purpose |
|---|---|
| `lead_events` | Inbound webhook lead events deduplicated by `(workspace_id, external_event_id)` |
| `campaigns` | Outbound batch campaign config, retry policy, schedule, and pause/cancel state |
| `campaign_contacts` | Per-contact campaign execution state, attempt counts, and exclusion reasons |
| `imports` | Contact import tracking linked to `cosmivo-imports` Storage objects and row error counts |

### Calling & Voice Sessions
| Table | Purpose |
|---|---|
| `calls` | Outbound & browser-test call records (mode, status, failure reason, rate snapshot, duration) |
| `call_events` | Provider/runtime monotonic state transitions and telephony events |
| `call_messages` | Turn-level message records inside a call |
| `call_transcripts` | Timestamped speaker turns with `is_partial` flag |
| `call_outcomes` | Extracted structured disposition, JSON outcome, summary, and `needs_review` flag |
| `voice_sessions` | Ephemeral WebSocket voice engine session records linked to `calls` |

### Prepaid Wallet & Ledger
| Table | Purpose |
|---|---|
| `wallets` | Workspace prepaid balance (`balance_paise`, `reserved_paise`, currency `INR`) |
| `wallet_ledger` | Append-only double-entry ledger (`topup`, `reserve`, `settle`, `release`, `adjustment`) |
| `credit_reservations` | Pre-dial cost holds released or settled atomically upon terminal call state |
| `usage_records` | Immutable per-call rated usage snapshots billed in pro-rata seconds |
| `rate_snapshots` | Immutable per-minute rate cards at dial time |
| `payments` | P1 payment gateway records (`Razorpay` disabled in P0) |

### Async Infrastructure & Security Audit
| Table | Purpose |
|---|---|
| `jobs` | Durable PostgreSQL background job queue (`SELECT ... FOR UPDATE SKIP LOCKED`) |
| `outbox_events` | Transactional event outbox emitted alongside state transitions |
| `integrations` | Workspace outbound webhook / CRM integration definitions (SSRF-validated URLs) |
| `webhook_deliveries` | Signed outbound webhook delivery attempts & retry state |
| `api_keys` | Hashed (`SHA-256`) scoped workspace API keys |
| `audit_logs` | Immutable security and billing audit trail |
| `idempotency_records` | Request deduplication enforcing `409 IDEMPOTENCY_CONFLICT` on mismatched replay |

---

## 3. Immutability Guards

Database triggers (`cosmivo_prevent_mutation()`) block `UPDATE` and `DELETE` operations on:
- `wallet_ledger`
- `audit_logs`
- `agent_versions`
- `rate_snapshots`
- `usage_records`
