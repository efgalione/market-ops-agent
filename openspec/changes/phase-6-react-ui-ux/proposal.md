# Phase 6: React + Tailwind CSS User UI/UX (`services/web/`)

## Why

Phases 1–5 delivered the PostgreSQL + `pgvector` foundation, deterministic `Decimal` pricing and analytics engine, Haystack hybrid RAG ingestion and retrieval pipelines, FastAPI REST bridge, TypeScript Strands Agent CLI with Human-in-the-Loop (HITL) guardrails, replenishment cadence/preference memory, and offline evaluation harness. However, all user interactions currently require CLI commands or raw HTTP requests.

Phase 6 introduces an interactive React + Tailwind CSS frontend (`services/web/`) backed by minimal, schema-strict HTTP endpoints on the FastAPI bridge (`POST /v1/ingest`, CORS) and the Strands Agent (`services/agent/` HTTP server + async HITL approval flow) so household users can ingest receipts/promos, search unit-price evidence, inspect price history and spike alerts, build optimized basket splits, and approve or reject HITL-gated actions in the browser.

## What Changes

1. **New React + Tailwind CSS Frontend (`services/web/`):**
   - Vite + React + TypeScript + Tailwind CSS application with four responsive views:
     - **Ingest:** Submit raw receipt/promo text with source metadata (`source_type`, `merchant`, `valid_from`, `valid_to`), displaying extracted observations, normalized unit prices, deduplication (`content_hash`) status, and `X-Trace-Id`.
     - **Evidence & Price History:** Hybrid search (`POST /v1/evidence/search`) with category/merchant/temporal filters, XSS-safe plain-text snippet rendering, price-history trends (`POST /v1/analytics/price-history`), price-spike alerts (`POST /v1/analytics/price-spike`), and replenishment cadence (`POST /v1/analytics/cadence`).
     - **Basket Split:** Interactive shopping list builder calling `POST /v1/analytics/basket-split` to visualize per-merchant allocations, total cost, and savings—rendering backend `Decimal` strings verbatim without client-side float arithmetic.
     - **Agent & HITL Confirmation:** Chat/prompt interface backed by the Strands Agent HTTP server, displaying tool-grounded answers, `X-Trace-Id`, and an interactive **HITL Approval Card** before any mutating tool (`confirm_basket_plan`, `update_household_preference`) executes.
2. **FastAPI Bridge Additions (`services/ingestion`):**
   - Add `POST /v1/ingest` (`IngestTextRequest` -> `IngestTextResult`, `extra="forbid"`) wired to the idempotent ingestion pipeline.
   - Add configurable `CORSMiddleware` exposing `X-Trace-Id` for browser clients.
3. **Agent HTTP Adapter (`services/agent`):**
   - Add an HTTP server (`npm run serve`) exposing `GET /health`, `POST /v1/agent/ask`, and `POST /v1/agent/hitl/resolve` with an async HITL gate so browser users can approve or reject pending mutations.
4. **CI & End-to-End Verification:**
   - Add `web-checks` (`npm run test:coverage` >= 90%, `npm run lint`, `npm run typecheck`, `npm run build`) to `.github/workflows/ci.yml`.
   - Extend Playwright E2E (`npm run test:e2e`) to test the full browser UI against the FastAPI bridge and Agent HTTP server.

## Capabilities

### New Capabilities
- `web-ui`: Interactive React + Tailwind CSS UI/UX (`services/web/`) for receipt/promo ingestion, hybrid evidence search & unit-price history, basket split visualization, and browser-based HITL confirmation flows.

### Modified Capabilities
- `api-bridge`: Add `POST /v1/ingest` idempotent ingestion endpoint and `CORSMiddleware` with `X-Trace-Id` exposure.
- `agent-harness`: Add HTTP server mode (`GET /health`, `POST /v1/agent/ask`, `POST /v1/agent/hitl/resolve`) with async browser-compatible HITL approval/rejection.

## Non-Goals

- User authentication, multi-tenant accounts, or role-based access control.
- Binary image/PDF OCR upload (Phase 6 ingests text receipts and promos).
- Client-side unit-price, spike, or basket-total arithmetic in JavaScript/TypeScript.

## Impact

- New workspace package: `services/web/` (React, TypeScript, Vite, Tailwind CSS, Vitest, React Testing Library, ESLint).
- Updated services: `services/ingestion/src/market_ops_ingestion/api/app.py` and `services/agent/src/` (new HTTP server & async HITL prompter).
- Updated CI: `.github/workflows/ci.yml` (`web-checks` + Playwright browser E2E).
