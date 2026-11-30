# cosmivo. — Beyond human hours.

**Cosmivo** (by Cosmic Digitalz) is an India-first autonomous conversational AI platform that enables businesses to create, version, test, and deploy AI voice employees capable of handling consented business conversations with measurable structured outcomes.

> **Current Phase:** P0 Controlled Pilot (`Workspace → AI Employee → Version → Deployment → Conversation → Outcome → Action`)

## Architecture Overview

- `apps/web` — Next.js App Router + TypeScript + Tailwind UI (Green & Beige Cosmivo design system)
- `apps/api` — FastAPI REST control plane + WebSocket media gateway (`/v1`)
- `engine/` — Provider-agnostic real-time voice runtime (`pipeline`, `adapters`, `tools`)
- `workers/` — Postgres-backed durable job runners (`dispatch`, `postprocess`, `webhooks`)
- `db/migrations/` — Authoritative PostgreSQL + `pgvector` + RLS schema migrations
- `packages/` — Shared TypeScript types (`packages/types`) & UI design tokens (`packages/ui`)
- `tests/` — Unit, integration, security (IDOR/tenant isolation/SSRF/replay), and multi-language Voice QA tests
- `docs/` — PRD, Requirements Matrix, Architecture, API, Security, Providers, ADRs, Setup

## Key Documentation
- [Requirements Matrix](docs/REQUIREMENTS_MATRIX.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [API Contract](docs/API.md)
- [Security & Privacy Engineering](docs/SECURITY.md)
- [Providers & Credentials](docs/PROVIDERS.md)
- [Architecture Decisions](docs/DECISIONS.md)
- [Setup Guide](docs/SETUP.md)
