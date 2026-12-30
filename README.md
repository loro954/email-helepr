# ReMail — Unified Mailbox & OTP Pickup Platform

A full-stack, self-hostable mailbox aggregation and verification-code (OTP) pickup platform inspired by [remail.best](https://remail.best). Built with **TanStack Start** (unified frontend + backend), **React 19**, **Bun**, and **`bun:sqlite`**.

## Architecture

- **Framework**: TanStack Start + TanStack Router (SSR, file-based routes, RPC `createServerFn`, REST server routes)
- **Runtime & Package Manager**: Bun (`bun --bun vite dev`, `bun --bun vite build`, `bun server.ts`)
- **Database**: Embedded SQLite via `bun:sqlite` (auto-migrated & seeded at `./data/remail.sqlite`, gitignored)
- **Auth**: Double-guard auth — `HttpOnly` cookie sessions (`Bun.password`) for console UI + SHA-256 hashed Bearer API keys (`rm_live_...`) for `/v1/open/*` and `/v1/pickup/*`
- **Styling**: Vanilla CSS design tokens with Light / Dark theme and EN / 中文 language toggle
- **Git Policy**: Lockfiles (`bun.lock`, `bun.lockb`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`) are intentionally ignored in `.gitignore` and never committed.

## Quick Start

```bash
# Install dependencies (no lockfile is committed)
bun install

# Start unified dev server (frontend + backend) on http://localhost:3000
bun run dev

# Typecheck & build production bundle
bun run typecheck
bun run build

# Run production server natively on Bun.serve
bun run start
```

## Demo Sandbox Credentials

Seeded automatically on first database boot:

- **Account**: `demo@remail.dev` / `demo123456`
- **API Key**: `rm_live_demo_sandbox_key_email_helper`
- **Demo Card Keys**: `REMAIL-WELCOME-500`, `REMAIL-DEV-1000`, `REMAIL-TEST-100`

## Key Routes

| Route | Description |
| --- | --- |
| `/` | Landing page with interactive `curl` / `fetch` / `bun` API snippet |
| `/projects` | Searchable project marketplace with category & suffix pricing |
| `/console` | Authenticated console (Overview, Orders & Live Pickup, Resources, Domains & Servers, API Keys, Wallet) |
| `/docs` | Interactive OpenAPI 3.0 explorer with live request runner |
| `/faq` | Architecture & operations FAQ |
| `/login` · `/register` | Session authentication (new accounts receive 100.00 credits) |

## REST API (`/v1`)

- `GET /v1/health` — runtime health check
- `GET /v1/openapi.json` — live OpenAPI 3.0.3 schema
- `GET /v1/open/apikey/profile` — Bearer API key & account profile
- `GET /v1/open/projects` · `GET /v1/open/projects/:projectId`
- `GET /v1/open/orders` · `POST /v1/open/orders` (supports `Idempotency-Key`)
- `POST /v1/open/orders/batch` · `GET /v1/open/orders/:orderNo`
- `GET /v1/pickup?orderNo=...` · `POST /v1/pickup/batch` · `GET /v1/pickup/messages/:messageId`
- `GET /v1/open/resources` · `POST /v1/open/resources/imports` · `POST /v1/open/resources/:id/validate` · `DELETE /v1/open/resources/:id`
- `GET / POST /v1/open/servers` · `GET / POST /v1/open/domains`
- `GET /v1/open/wallet` · `GET /v1/open/wallet/transactions` · `POST /v1/open/cards/redeem`
- `POST /v1/inbound/webhook` — inbound email ingestion & regex OTP extraction

## Environment Variables

Copy `.env.example` to `.env` if you want to override defaults:

- `PORT` (default: `3000`)
- `APP_ORIGIN` (default: `http://localhost:3000`)
- `DATABASE_PATH` (default: `./data/remail.sqlite`)
- `INBOUND_WEBHOOK_SECRET` (optional `X-Webhook-Secret` check on `/v1/inbound/webhook`)
- `SESSION_SECRET` (optional session secret override)
