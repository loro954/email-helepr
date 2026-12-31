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

# Typecheck, test & build production bundle
bun run typecheck
bun test
bun run build

# Run production server natively on Bun.serve
bun run start

# Or run via Docker with a persistent SQLite volume
docker build -t remail .
docker run -p 3000:3000 -v remail-data:/data \
  -e INBOUND_WEBHOOK_SECRET=replace-me \
  -e CREDENTIAL_ENCRYPTION_KEY=replace-me \
  remail
```

## Demo Sandbox Credentials

Seeded automatically on first database boot when `NODE_ENV !== 'production'` (or when `SEED_DEMO=true`):

- **Account**: `demo@remail.dev` / `demo123456`
- **API Key**: `rm_live_demo_sandbox_key_email_helper`
- **Demo Card Keys**: `REMAIL-WELCOME-500`, `REMAIL-DEV-1000`, `REMAIL-TEST-100`

## Key Routes

| Route | Description |
| --- | --- |
| `/` | Landing page with interactive `curl` / `fetch` / `bun` API snippet |
| `/projects` | Searchable project marketplace with category & suffix pricing |
| `/console` | Authenticated console (Overview, Orders & Live Pickup, Resources, Domains & Servers, API Keys, Wallet, plus Admin panel for `role=admin`) |
| `/docs` | Interactive OpenAPI 3.0 explorer with live request runner |
| `/faq` | Architecture & operations FAQ |
| `/login` · `/register` | Session authentication (new accounts receive 100.00 credits) |

## REST API (`/v1`)

All authenticated `/v1/open/*` and `/v1/pickup/*` routes enforce API key scopes (`orders:write`, `pickup:read`, `resources:write`, `wallet:read`, `wallet:write`) and per-key rate limits (`429 RATE_LIMITED`). Admin routes under `/v1/admin/*` require `role='admin'`.

- `GET /v1/health` — runtime health check
- `GET /v1/openapi.json` — live OpenAPI 3.0.3 schema
- `GET /v1/open/apikey/profile` — Bearer API key & account profile
- `GET /v1/open/projects` · `GET /v1/open/projects/:projectId`
- `GET /v1/open/orders` · `POST /v1/open/orders` (supports `Idempotency-Key` and `supply` isolation)
- `POST /v1/open/orders/batch` · `GET /v1/open/orders/:orderNo`
- `GET /v1/pickup?orderNo=...` · `POST /v1/pickup/batch` · `GET /v1/pickup/messages/:messageId`
- `GET /v1/open/resources` · `POST /v1/open/resources/imports` (AES-256-GCM encrypted credentials) · `POST /v1/open/resources/:id/validate` (syntax + DNS MX check) · `DELETE /v1/open/resources/:id`
- `GET / POST /v1/open/servers` · `PATCH / DELETE /v1/open/servers/:serverId` · `POST /v1/open/servers/:serverId/test` (SSRF-guarded TCP/TLS/HTTP connectivity check) · `POST /v1/open/servers/:serverId/poll` (on-demand IMAP/POP3 poll + OTP ingestion)
- `GET / POST /v1/open/domains` · `POST /v1/open/domains/:domainId/verify` (DNS MX verification)
- `GET /v1/open/wallet` · `GET /v1/open/wallet/transactions` · `POST /v1/open/cards/redeem`
- `POST /v1/inbound/webhook` — accepts generic JSON, Resend, Mailgun (JSON/form), and raw RFC 5322 MIME payloads with regex OTP extraction (`X-Webhook-Secret` verified in constant time; required in production)
- `GET /v1/admin/overview` — aggregate platform & polling metrics
- `GET / POST /v1/admin/projects` · `PATCH /v1/admin/projects/:projectId` — project pricing, regex, timeout & active controls
- `GET /v1/admin/resources` · `POST /v1/admin/resources/imports` · `PATCH / DELETE /v1/admin/resources/:resourceId` — shared public mailbox pool management
- `GET / POST /v1/admin/cards` — list and mint prepaid card keys
- `GET / POST /v1/admin/announcements` · `DELETE /v1/admin/announcements/:announcementId` — bilingual EN/ZH announcements
- `GET /v1/admin/users` · `PATCH /v1/admin/users/:userId` — role updates & ledger-tracked balance adjustments

## Environment Variables

Copy `.env.example` to `.env` if you want to override defaults:

- `PORT` (default: `3000`)
- `APP_ORIGIN` (default: `http://localhost:3000`)
- `DATABASE_PATH` (default: `./data/remail.sqlite`)
- `INBOUND_WEBHOOK_SECRET` (`X-Webhook-Secret` verification on `/v1/inbound/webhook`; required in production)
- `CREDENTIAL_ENCRYPTION_KEY` (AES-256-GCM key for stored mailbox & mail-server secrets; required in production unless `SESSION_SECRET` is set)
- `SESSION_SECRET` (fallback secret when `CREDENTIAL_ENCRYPTION_KEY` is unset)
- `INBOUND_MX_TARGET` (default: `mx.remail-local.dev`)
- `ORDER_EXPIRY_SWEEP_MS` (default: `30000`, `0` disables background sweep)
- `MAIL_POLL_INTERVAL_MS` (default: `60000`, `0` disables background IMAP/POP3 polling worker)
- `ADMIN_EMAILS` (comma-separated emails automatically granted `role='admin'` upon registration)
- `ALLOW_PRIVATE_MAIL_HOSTS` (default: `false`; blocks loopback, RFC 1918, link-local metadata, CGNAT, and `*.internal` hosts in mail server tests & IMAP/POP3 polling unless set to `true`)
- `SEED_DEMO` (`true` / `false`; defaults to `true` in dev, `false` in production)
