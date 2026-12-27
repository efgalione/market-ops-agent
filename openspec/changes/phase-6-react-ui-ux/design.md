# Phase 6 Design: React + Tailwind CSS UI/UX & Browser Integration

## Architecture Overview

```text
  Browser (services/web/, Vite :5173)
     ├── /api/ingestion/* ──▶ FastAPI Bridge (services/ingestion/, :8000)
     │                          ├── POST /v1/ingest (idempotent Haystack/DB ingestion)
     │                          ├── POST /v1/evidence/search (hybrid RAG)
     │                          ├── POST /v1/analytics/{price-history,basket-split,price-spike,cadence}
     │                          └── GET/POST/DELETE /v1/preferences
     └── /api/agent/*     ──▶ Strands Agent HTTP Server (services/agent/, :3001)
                                ├── GET  /health
                                ├── POST /v1/agent/ask
                                └── POST /v1/agent/hitl/resolve
```

## Key Design Decisions

1. **Zero Client-Side Math:**
   `services/web/` treats all numeric prices, unit prices, totals, and savings as display-only strings/numbers returned by FastAPI. It never normalizes units or sums basket totals in JS.
2. **UI Styling with Tailwind CSS:**
   `services/web/` uses Tailwind CSS (`@tailwindcss/vite` / Tailwind v4) for utility-first responsive layout, accessible focus states, status badges (spike alerts, HITL pending/approved/rejected states), and clean card/table presentation without external component-library bloat.
2. **Async HITL Bridge in `services/agent/`:**
   `hitlGate.ts` already abstracts `HitlPrompter`. For HTTP mode, `createHttpHitlManager()` creates a pending promise keyed by `requestId` (UUID) when a mutating tool requests confirmation. `POST /v1/agent/ask` races the agent run against a `pendingHitl` notification so it can return `status: "awaiting_hitl"` immediately to the browser, and `POST /v1/agent/hitl/resolve` resolves the pending promise and awaits the final agent turn.
3. **Configurable FastAPI Ingestion Adapter:**
   `create_app()` accepts an optional `ingestion_service: IngestionServiceProtocol | None = None` alongside `analytics_repository`, `preference_repository`, and `retriever`, keeping unit tests and Playwright E2E deterministic with injected fakes while supporting `load_env_defaults=True` in local dev.
4. **XSS-Safe Rendering:**
   All untrusted receipt/promo snippets from `/v1/evidence/search` and `/v1/ingest` are rendered via standard React JSX text nodes (never `dangerouslySetInnerHTML`).
5. **Coverage & Quality Gates:**
   - `services/web/`: Vitest + React Testing Library + `@vitest/coverage-v8` with 90% coverage thresholds, ESLint, `tsc --noEmit`, `vite build` (including Tailwind CSS compilation).
   - `services/agent/` & `services/ingestion/`: existing 90% coverage, lint, format, and typecheck gates remain enforced.
   - Playwright E2E (`npm run test:e2e`): launches FastAPI (fake/in-memory backends), Agent HTTP server (mock Strands model), and Vite preview/dev server (`services/web/`) to verify all 4 UI views + HITL approval/rejection in Chromium.
