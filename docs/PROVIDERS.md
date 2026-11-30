# External Credentials & Provider Matrix

Cosmivo never couples core business logic to a single speech, LLM, or telephony vendor. When credentials for an external provider are absent, Cosmivo uses clearly labeled **development/simulation adapters** for browser/pipeline verification and **blocks live PSTN execution fail-closed** rather than fabricating external telephone calls.

## 1. Provider Interfaces

| Layer | Interface (`engine/adapters/base.py`) | P0 Target Providers | Dev / Offline Adapter |
|---|---|---|---|
| STT | `SpeechToTextProvider` (`open`, `push_audio`, `partial`, `final`, `close`) | Sarvam AI (`saarika`/`saaras`), Deepgram (`nova-2`/`nova-3`) | `DevMockSTTAdapter` (deterministic transcript + streaming partial events + simulated latency timestamps) |
| LLM | `LLMProvider` (`stream_turn`, `cancel`, `tool_request`, `usage`) | Google Gemini (`gemini-2.5-flash`), OpenAI (`gpt-4o-mini`) | `DevGroundedLLMAdapter` (grounded knowledge retrieval + structured extraction + opt-out tool call + token streaming) |
| TTS | `TextToSpeechProvider` (`stream_audio`, `cancel`, `close`) | Sarvam AI (`bulbul` for `en-IN`, `hi-IN`, `te-IN`) | `DevMockTTSAdapter` (synthesizes valid PCM/WAV frames for browser playback without external keys) |
| Telephony | `TelephonyProvider` (`dial`, `hangup`, `transfer`, `verify_event`, `normalize_status`, `media_handshake`) | Exotel (or other TRAI-compliant licensed Indian provider after KYC) | `DevSandboxTelephonyAdapter` (explicitly marked `sandbox`; live PSTN dialing disabled unless `COSMIVO_ALLOW_LIVE_PSTN=true` & valid credentials configured) |
| Database / Auth | PostgreSQL + Supabase Auth + Object Storage | Supabase PostgreSQL 16 + `pgvector` | Local SQLite (`COSMIVO_DATABASE_URL=sqlite:///...`) + local HMAC JWT auth (`COSMIVO_AUTH_MODE=local`) |
| Payments (P1) | Razorpay Orders & Webhooks | Razorpay (INR) | Disabled in P0 (`501 P1_FEATURE_UNAVAILABLE`); webhook signature verification unit-tested |

## 2. Supported P0 Language & Voice Matrix (FR-06)

Only verified combinations are enabled in the `voices` catalog; unsupported `(language, voice_id)` pairs are rejected with `422 UNSUPPORTED_VOICE_LANGUAGE_PAIR`.

| Locale | Language | Voice ID | Display Name | Provider | Gender / Style |
|---|---|---|---|---|---|
| `en-IN` | English (India) | `sarvam-meera-en` | Meera (English - India) | `sarvam` | Warm, clear professional |
| `en-IN` | English (India) | `sarvam-arvind-en` | Arvind (English - India) | `sarvam` | Calm, authoritative |
| `hi-IN` | Hindi | `sarvam-ananya-hi` | Ananya (Hindi) | `sarvam` | Conversational polite |
| `hi-IN` | Hindi | `sarvam-kabir-hi` | Kabir (Hindi) | `sarvam` | Steady consultative |
| `te-IN` | Telugu | `sarvam-kavya-te` | Kavya (Telugu) | `sarvam` | Natural courteous |
| `te-IN` | Telugu | `sarvam-siddharth-te` | Siddharth (Telugu) | `sarvam` | Clear structured |

## 3. Required Environment Variables

See `.env.example` for the complete list. Key variables:

- **Core App & Database**:
  - `COSMIVO_ENV`: `development` | `staging` | `production`
  - `COSMIVO_DATABASE_URL`: PostgreSQL DSN in staging/prod (`postgresql+psycopg://...`); defaults to local SQLite for zero-dependency pilot dev
  - `COSMIVO_JWT_SECRET`: High-entropy signing secret (>= 32 chars) for local/session JWTs and short-lived media tokens
  - `COSMIVO_AUTH_MODE`: `local` | `supabase`
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (server-side only; never expose service role key to browser)
- **Speech & LLM Providers**:
  - `COSMIVO_STT_PROVIDER`: `mock` | `sarvam` | `deepgram`
  - `SARVAM_API_KEY`
  - `DEEPGRAM_API_KEY`
  - `COSMIVO_LLM_PROVIDER`: `mock` | `gemini` | `openai`
  - `GEMINI_API_KEY`
  - `OPENAI_API_KEY`
  - `COSMIVO_TTS_PROVIDER`: `mock` | `sarvam`
- **Telephony (PSTN)**:
  - `COSMIVO_TELEPHONY_PROVIDER`: `disabled` | `sandbox` | `exotel`
  - `COSMIVO_ALLOW_LIVE_PSTN`: `false` (must remain `false` until Release Gate G2 KYC/route approval)
  - `EXOTEL_ACCOUNT_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SUBDOMAIN`, `EXOTEL_WEBHOOK_SECRET`, `EXOTEL_CALLER_ID`
- **Observability & Billing**:
  - `SENTRY_DSN` (with PII scrubbing hook enabled)
  - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (P1)
