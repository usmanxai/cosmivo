# Cosmivo Local & Supabase Setup Guide

## Prerequisites

- **Python 3.12+** (virtual environment `.venv` at repository root)
- **Node.js 20+** and `npm`
- **Optional for live Supabase Stack**: Supabase project credentials (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`) or local Docker + Supabase CLI (`supabase start`)

---

## 1. Environment Configuration

Copy `.env.example` to `.env` at repo root and `apps/web/.env.local` for frontend config:

- **Offline / CI mode (zero external services)**:
  - `COSMIVO_DATABASE_URL=sqlite:///./.data/cosmivo_dev.db`
  - `COSMIVO_AUTH_MODE=dev_stub` (local dev only) or `supabase` with `SUPABASE_JWT_SECRET` set
  - `COSMIVO_STORAGE_MODE=local`
  - `COSMIVO_STT_PROVIDER=mock`, `COSMIVO_LLM_PROVIDER=mock`, `COSMIVO_TTS_PROVIDER=mock`, `COSMIVO_TELEPHONY_PROVIDER=sandbox`
- **Live Supabase mode**:
  - Set `COSMIVO_DATABASE_URL=postgresql+psycopg://postgres:PASSWORD@db.<PROJECT>.supabase.co:5432/postgres?sslmode=require`
  - Set `COSMIVO_AUTH_MODE=supabase`
  - Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` in `.env`
  - Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `apps/web/.env.local`
  - **NEVER** expose `SUPABASE_SERVICE_ROLE_KEY` to `NEXT_PUBLIC_*` or browser code.
  - Apply SQL migrations from [`supabase/migrations/`](../supabase/migrations/) (`0001`, `0002`, `0003`) and [`supabase/seed.sql`](../supabase/seed.sql) via Supabase CLI (`supabase db push`) or SQL Editor.

---

## 2. Backend & Test Verification (Python)

```powershell
# Activate or use repo .venv directly
.\.venv\Scripts\python.exe -m pip install -r apps\api\requirements.txt

# Lint, Typecheck & Full Test Suite
.\.venv\Scripts\ruff.exe check apps/api engine workers tests packages
.\.venv\Scripts\mypy.exe apps/api/app engine workers
.\.venv\Scripts\pytest.exe tests -v
```

Run FastAPI control plane locally:

```powershell
.\.venv\Scripts\uvicorn.exe app.main:app --app-dir apps\api --host 127.0.0.1 --port 8000
```

---

## 3. Workers & Voice Engine

Run PostgreSQL job dispatcher / postprocess / webhook workers (`workers/runner.py`) or standalone Pipecat voice runtime (`engine/runtime/pipecat_worker.py`):

```powershell
.\.venv\Scripts\python.exe workers/runner.py
```

---

## 4. Frontend (`apps/web`)

```powershell
Set-Location apps\web
npm install
npm run lint
npm run typecheck
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).
