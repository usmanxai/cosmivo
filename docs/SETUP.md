# Cosmivo Setup & Local Development Guide

## Prerequisites
- **Node.js** `>= 20` and `npm`
- **Python** `>= 3.12` (verified on Python `3.14.6`)
- Optional for production/staging parity: **PostgreSQL 16** (with `pgvector` extension) or **Supabase**

## 1. Environment Variables
Copy `.env.example` to `.env` (for backend/engine) and `apps/web/.env.local` (for frontend):
- `COSMIVO_ENV=development`
- `COSMIVO_DATABASE_URL=sqlite:///./.data/cosmivo_dev.db` (or `postgresql+psycopg://user:pass@host:5432/cosmivo`)
- `COSMIVO_JWT_SECRET=<random-32+-char-secret>`
- `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000/v1`

> Never place provider API keys, JWT secrets, or Supabase service role keys in `NEXT_PUBLIC_*` variables.

## 2. Database Migrations (PostgreSQL / Supabase)
Apply migrations in order when targeting PostgreSQL:
1. `db/migrations/0001_init_core.sql`
2. `db/migrations/0002_rls_and_ledger_guards.sql`
3. `db/migrations/0003_seed_voices.sql`

When running locally against SQLite (`COSMIVO_DATABASE_URL=sqlite:///...`), `apps/api` automatically creates tables and seeds the P0 `voices` catalog on startup.

## 3. Backend Setup (`apps/api`, `engine`, `workers`)
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps\api\requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --app-dir apps\api --reload --host 127.0.0.1 --port 8000
```

## 4. Frontend Setup (`apps/web`)
```powershell
cd apps\web
npm install
npm run dev
```
Open `http://localhost:3000`.

## 5. Running Workers
Workers can run standalone or in-process during local development:
```powershell
.\.venv\Scripts\python.exe -m workers.runner
```

## 6. Deploying `apps/web` to Netlify
A repository-level [netlify.toml](../netlify.toml) configures Netlify for the `apps/web` Next.js monorepo app:
1. Connect the repository to Netlify (Netlify automatically reads `base = "apps/web"`, `command = "npm run build"`, and `publish = ".next"`).
2. Configure Netlify environment variables (never expose backend/provider secrets in `NEXT_PUBLIC_*`):
   - `NEXT_PUBLIC_API_BASE_URL=https://api.your-cosmivo-domain.com/v1`
   - `NEXT_PUBLIC_WS_BASE_URL=wss://api.your-cosmivo-domain.com/v1`
3. Add your Netlify site origin (e.g. `https://your-site.netlify.app`) to `COSMIVO_CORS_ORIGINS` on the FastAPI backend.

## 7. Running Tests & Quality Gates
```powershell
# Backend & engine tests
.\.venv\Scripts\pytest.exe tests

# Frontend lint, typecheck & build
cd apps\web
npm run lint
npm run typecheck
npm run build
```
