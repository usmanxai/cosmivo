# External Credentials & Provider Matrix

Cosmivo never couples core business logic to a single speech, LLM, or telephony vendor, and never exposes provider credentials or `SUPABASE_SERVICE_ROLE_KEY` to browser clients. When external provider keys are omitted, Cosmivo uses clearly labeled **development/simulation adapters** for browser/pipeline verification and **blocks live PSTN execution fail-closed**.

## 1. Provider Interfaces

| Layer | Interface (`engine/adapters/base.py` / `engine/providers/`) | P0 Target Providers | Dev / Offline Adapter |
|---|---|---|---|
| STT | `SpeechToTextProvider` (`open`, `push_audio`, `partial`, `final`, `close`) | Sarvam AI (`saarika`/`saaras`), Deepgram (`nova-2`/`nova-3`) | `DevMockSTTAdapter` (deterministic transcript + streaming partial events + simulated latency timestamps) |
| LLM | `LLMProvider` (`stream_turn`, `cancel`, `tool_request`, `usage`) | Google Gemini (`gemini-2.5-flash`), OpenAI (`gpt-4o-mini`) | `DevGroundedLLMAdapter` (grounded knowledge retrieval + structured extraction + opt-out tool call + token streaming) |
| TTS | `TextToSpeechProvider` (`stream_audio`, `cancel`, `close`) | Sarvam AI (`bulbul` for `en-IN`, `hi-IN`, `te-IN`) | `DevMockTTSAdapter` (synthesizes valid PCM/WAV frames for browser playback without external keys) |
| Telephony | `TelephonyProvider` (`dial`, `hangup`, `transfer`, `verify_event`, `normalize_status`, `media_handshake`) | Exotel (or other TRAI-compliant licensed Indian provider after KYC) | `DevSandboxTelephonyAdapter` (explicitly marked `sandbox`; live PSTN dialing disabled unless `COSMIVO_ALLOW_LIVE_PSTN=true` & valid credentials configured) |
| Database / Auth / Storage | Supabase PostgreSQL 16 + `pgvector` + Auth + Storage + Realtime | Supabase Managed Platform / local Supabase CLI | Local SQLite (`COSMIVO_DATABASE_URL=sqlite:///...`) + mocked HS256 Supabase JWT (`COSMIVO_AUTH_MODE=dev_stub` or `SUPABASE_JWT_SECRET`) + local signed storage (`COSMIVO_STORAGE_MODE=local`) |
| Payments (P1) | Razorpay Orders & Webhooks | Razorpay (INR) | Disabled in P0 (`501 P1_FEATURE_UNAVAILABLE`); webhook signature verification unit-tested |

## 2. Supported P0 Language & Voice Matrix (FR-06)

Only verified combinations enabled in the `voices` table (`supabase/seed.sql`) are permitted; unsupported `(language, voice_id)` pairs are rejected with `422 UNSUPPORTED_VOICE_LANGUAGE_PAIR`.

| Locale | Language | Voice ID | Display Name | Provider | Gender / Style |
|---|---|---|---|---|---|
| `en-IN` | English (India) | `sarvam-meera-en` | Meera (English - India) | `sarvam` | Warm, clear professional |
| `en-IN` | English (India) | `sarvam-arvind-en` | Arvind (English - India) | `sarvam` | Calm, authoritative |
| `hi-IN` | Hindi | `sarvam-ananya-hi` | Ananya (Hindi) | `sarvam` | Conversational polite |
| `hi-IN` | Hindi | `sarvam-kabir-hi` | Kabir (Hindi) | `sarvam` | Steady consultative |
| `te-IN` | Telugu | `sarvam-kavya-te` | Kavya (Telugu) | `sarvam` | Natural courteous |
| `te-IN` | Telugu | `sarvam-siddharth-te` | Siddharth (Telugu) | `sarvam` | Clear structured |

## 3. Required Environment Variables

See `.env.example` for the full set:

- **Application & Supabase Platform**:
  - `COSMIVO_ENV`: `development` | `staging` | `production`
  - `COSMIVO_DATABASE_URL`: Supabase PostgreSQL DSN (`postgresql+psycopg://...`) or local SQLite fallback
  - `COSMIVO_AUTH_MODE`: `supabase` (default) | `dev_stub` (blocked outside dev/test)
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server-side only), `SUPABASE_JWT_SECRET`
  - `COSMIVO_STORAGE_MODE`: `supabase` | `local`
  - `COSMIVO_JWT_SECRET`: High-entropy signing secret (>= 32 chars) for internal session/media/storage fallback tokens
- **Voice AI & Telephony Providers**:
  - `COSMIVO_STT_PROVIDER`, `COSMIVO_LLM_PROVIDER`, `COSMIVO_TTS_PROVIDER`, `COSMIVO_TELEPHONY_PROVIDER`, `COSMIVO_ALLOW_LIVE_PSTN`
  - `SARVAM_API_KEY`, `DEEPGRAM_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`
  - `EXOTEL_ACCOUNT_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SUBDOMAIN`, `EXOTEL_WEBHOOK_SECRET`, `EXOTEL_CALLER_ID`
- **Next.js Public Vars (`apps/web/.env.local`)**:
  - `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WS_BASE_URL`
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (NEVER `SUPABASE_SERVICE_ROLE_KEY`)
