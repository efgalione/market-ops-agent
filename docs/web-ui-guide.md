# Phase 6 Guide: React + Tailwind CSS Web UI/UX

The Phase 6 frontend (`services/web/`) provides an interactive browser interface over the FastAPI analytics/RAG bridge (`services/ingestion/`) and the Strands Agent HTTP server (`services/agent/`).

## Architecture & Deterministic Boundary

```text
Browser (Vite :5173)
  ├── /api/ingestion/* ──▶ FastAPI Bridge (:8000)
  │                          ├── POST /v1/ingest
  │                          ├── POST /v1/evidence/search
  │                          └── POST /v1/analytics/{price-history,price-spike,cadence,basket-split}
  └── /api/agent/*     ──▶ Strands Agent HTTP Server (:3001)
                             ├── GET  /health
                             ├── POST /v1/agent/ask
                             └── POST /v1/agent/hitl/resolve
```

- **Zero client-side math:** All unit-price normalizations, rolling-window spike deltas, cadence intervals, and basket split totals/savings are rendered verbatim from backend `Decimal`-formatted strings.
- **XSS-safe evidence rendering:** Untrusted receipt/promo snippets are rendered strictly as React JSX text nodes (never `dangerouslySetInnerHTML`).
- **Trace correlation:** Every request surfaces the backend `X-Trace-Id` header on results and error banners (`ErrorBanner.tsx`).

## Views

1. **Ingest (`IngestView.tsx`):** Submits raw receipt/promo text with optional `source_type`, `merchant`, `valid_from`, and `valid_to` metadata to `POST /v1/ingest`, displaying inserted counts, skipped SHA-256 duplicates, and extracted normalized observations.
2. **Evidence & History (`EvidenceHistoryView.tsx`):** Runs hybrid dense + lexical search (`POST /v1/evidence/search`) with category/merchant/`top_k` filters, and loads item price history, spike alerts, and replenishment cadence.
3. **Basket Split (`BasketSplitView.tsx`):** Dynamic multi-item shopping list calling `POST /v1/analytics/basket-split` to render per-merchant allocations, subtotals, savings, and unavailable-item warnings.
4. **Agent & HITL (`AgentHitlView.tsx`):** Sends prompts to `POST /v1/agent/ask`. When a mutating tool (`confirm_basket_plan` or `update_household_preference`) requires confirmation, `HttpHitlManager` pauses the agent run and returns `status: "awaiting_hitl"`. The UI renders an interactive **HITL Confirmation Required** dialog; clicking **Approve & Execute** or **Reject** calls `POST /v1/agent/hitl/resolve` to resume or cancel the mutation.

## Local Development

Start the three local services in separate terminals:

```bash
# 1. FastAPI Bridge (port 8000)
cd services/ingestion
uv run uvicorn market_ops_ingestion.api.app:app --reload

# 2. Strands Agent HTTP Server (port 3001)
cd services/agent
npm run dev:serve

# 3. React + Tailwind CSS Frontend (port 5173)
cd services/web
npm run dev
```

Verify readiness and production bundle:

```bash
cd services/web
npm run smoke
```

### Environment Variables

- `CORS_ALLOW_ORIGINS` (FastAPI & Agent HTTP server): Comma-separated allowed origins (defaults to `http://localhost:5173,http://127.0.0.1:5173`).
- `AGENT_PORT` (Agent HTTP server): Port to listen on (default `3001`).
- `VITE_INGESTION_PROXY_TARGET` / `VITE_AGENT_PROXY_TARGET` (Vite dev server): Proxy targets for `/api/ingestion` and `/api/agent`.
- `VITE_INGESTION_API_URL` / `VITE_AGENT_API_URL` (Browser build): Direct API base URLs when not using the Vite proxy.
