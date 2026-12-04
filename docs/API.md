# Cosmivo API Specification (`/v1`)

Base path: `/v1` (aliases mounted under `/api/v1`) · Format: `application/json` · Timestamps: ISO 8601 UTC (`...Z`) · Pagination: cursor-based (`limit` default `25`, max `100`, `cursor`).

## Error Envelope
All error responses (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `503`) return:
```json
{
  "code": "VALIDATION_ERROR",
  "message": "Human-readable explanation without internal secrets",
  "request_id": "req_01J...",
  "field_errors": [
    { "field": "phone_e164", "message": "Must be valid E.164 format" }
  ]
}
```

## Endpoints (P0 Control Plane & Media)

### Public First-Page Voice Preview (Unauthenticated)
- `GET /v1/public/voices` — List enabled P0 voice presets (`en-IN`, `hi-IN`, `te-IN`) without authentication
- `POST /v1/public/voice-preview` — Rate-limited public sample script + audio preview for landing-page visitors (zero tenant data, zero PSTN)

### Authentication & Workspaces
- `GET /v1/auth/config` — Auth mode and public client capability metadata
- `POST /v1/auth/signup` — Register user via Supabase Auth (or offline `dev_stub` mode); no passwords stored in Cosmivo tables
- `POST /v1/auth/verify-email` — Verify email address (`dev_stub`) / sync verified status (`FR-01`)
- `POST /v1/auth/login` — Authenticate via Supabase Auth (`grant_type=password`) or `dev_stub` and receive JWT access token
- `GET /v1/auth/me` — Current `profiles` user & `workspace_members` memberships
- `GET /v1/workspaces` — List workspaces user belongs to
- `POST /v1/workspaces` — Create workspace (requires verified email; initializes `wallets` INR balance)
- `GET /v1/workspaces/current` — Current active workspace (`X-Workspace-Id` or default membership)
- `PATCH /v1/workspaces/current` — Update workspace timezone, compliance settings, calling window (Owner/Admin)

### Voices & AI Employees (Studio)
- `GET /v1/voices` — List supported voice presets & allowed locales (`en-IN`, `hi-IN`, `te-IN`)
- `GET /v1/agents` — List AI employees in workspace
- `POST /v1/agents` — Create draft AI employee (`FR-02`)
- `GET /v1/agents/{id}` — Retrieve agent draft + latest published version metadata
- `PATCH /v1/agents/{id}` — Edit draft configuration without affecting active published versions
- `POST /v1/agents/{id}/publish` — Validate config & voice/locale pair, compute SHA-256 hash, create immutable `agent_versions` row (`FR-03`)
- `POST /v1/agents/{id}/archive` — Archive agent
- `POST /v1/agents/{id}/rollback` — Create new immutable publication from historical version (`FR-03`)
- `GET /v1/agents/{id}/versions` — List immutable version history
- `POST /v1/agents/{id}/test-sessions` — Issue short-lived single-use browser media token (`FR-04`)

### Knowledge Base (Workspace-Scoped)
- `GET /v1/knowledge-sources` — List workspace text knowledge sources
- `POST /v1/knowledge-sources` — Create text source & generate indexed chunks (`FR-05`)
- `PATCH /v1/knowledge-sources/{id}` — Update text source and re-chunk
- `DELETE /v1/knowledge-sources/{id}` — Delete knowledge source and cascade delete chunks
- `POST /v1/knowledge-sources/search` — Preview workspace-scoped chunk retrieval

### Contacts, Consents & Suppressions
- `GET /v1/contacts` — Search & list workspace contacts
- `POST /v1/contacts` — Create/upsert contact with E.164 normalization (`FR-21`)
- `GET /v1/contacts/{id}` — Contact detail with consent evidence, suppression state & call history
- `POST /v1/contacts/import` — Validate CSV rows, report errors, import valid contacts
- `POST /v1/contacts/{id}/consents` — Record consent evidence (`purpose`, `status`, `evidence_ref`)
- `GET /v1/suppressions` — List suppressed numbers
- `POST /v1/suppressions` — Add suppression (`FR-17`) and cancel future queued calls for that number
- `DELETE /v1/suppressions/{id}` — Deactivate suppression (audited)

### Instant Leads, Calls & Campaigns
- `POST /v1/leads/instant` — Authenticated (`Authorization: Bearer` or `X-Api-Key`) + `Idempotency-Key` + `external_event_id` → `202 Accepted` (`409` on payload mismatch)
- `GET /v1/leads/instant` — List recent instant lead ingestions and job states
- `POST /v1/calls` — Queue approved single outbound call through Mandatory Dispatch Gate (`FR-11`)
- `GET /v1/calls` — Filter calls by date, status, agent, campaign, direction
- `GET /v1/calls/{id}` — Full call detail: timestamps, agent version snapshot, transcript segments, summary, structured outcome, review flag, latency metrics, ledger settlement
- `POST /v1/calls/{id}/opt-out` — Trigger caller opt-out during/after call (`FR-17`)
- `GET /v1/campaigns` — List campaigns
- `POST /v1/campaigns` — Create draft campaign (`FR-13`, `FR-14`)
- `GET /v1/campaigns/{id}` — Campaign detail, eligibility stats, cost estimate & contact states
- `POST /v1/campaigns/{id}/contacts` — Attach mapped CSV/contacts & validate eligibility
- `POST /v1/campaigns/{id}/{action}` — `start`, `pause`, `resume`, `cancel` (`FR-14`)

### Wallet, Ledger, Analytics & Settings
- `GET /v1/wallet` — Current available & reserved balance in paise + currency (`INR`)
- `GET /v1/ledger` — Immutable append-only credit/reservation/settlement/release entries (`FR-30`–`FR-32`)
- `GET /v1/analytics/overview` — Call counts, connected minutes, outcome breakdown, finalized spend matching ledger (`FR-24`)
- `GET/POST /v1/settings/api-keys`, `DELETE /v1/settings/api-keys/{id}` — Integration API keys (plaintext displayed once)
- `POST /v1/payments/orders` — Explicitly returns `501` (`P1_FEATURE_UNAVAILABLE` — Razorpay deferred to P1)

### Webhooks, Storage, Media & Platform Admin
- `POST /v1/webhooks/telephony/{provider}` — Signature-verified provider event ingestion with monotonic state reconciliation (`FR-16`)
- `POST /v1/webhooks/payments/razorpay` — Raw-body signature verification guard (P1)
- `GET /v1/storage/signed` — HMAC-signed private local storage read fallback (Supabase Storage signed URLs in production)
- `WS /v1/media/{session_id}` — Authenticated real-time browser test session (audio frames + JSON transcript/turn/latency events)
- `GET /v1/admin/workspaces`, `POST /v1/admin/workspaces/{id}/suspend`, `POST /v1/admin/workspaces/{id}/unsuspend`, `POST /v1/admin/workspaces/{id}/wallet-adjustments`, `GET /v1/admin/provider-health`, `GET /v1/admin/audit-logs`, `GET /v1/admin/jobs` — Restricted to `platform_admin` (legacy `/v1/admin/tenants/*` route aliases preserved; `FR-33`)
