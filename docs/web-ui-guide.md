# Web UI Guide: React + Tailwind CSS

The frontend (`services/web/`) provides an interactive browser interface over the FastAPI analytics/RAG bridge (`services/ingestion/`) and the Strands Agent HTTP server (`services/agent/`).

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

## Modes

- **Consumer (default, `ConsumerAgentView.tsx`):** Provides a plain-language chat using the existing `POST /v1/agent/ask` and `POST /v1/agent/hitl/resolve` contracts. It shows a request-in-progress status, the returned answer, an `awaiting_hitl` approval request, or a recoverable error with retry.
- **Admin:** An explicit presentation switch exposes all four existing technical views: Agent & HITL, Basket Split, Ingest, and Evidence & History. It is not an authentication or authorization boundary.
- Both modes share the same application shell, light/dark theme state, and CSS theme tokens. Switching modes preserves the selected theme and in-progress view state; the theme preference is persisted, but the Admin mode is not.

## Consumer experience and limits

- **Pasta UI surfaces:** Message bubbles, the prompt input, run status, activity list, approval card, and shopping-total card are adapted registry components. The prompt does not expose model selection, tool selection, or file upload controls that the API cannot honor.
- **Truthful run state:** The current agent HTTP flow is request/response, not streaming. Consumer mode does not simulate tool-by-tool progress and does not display model token counts, context-window usage, or model-inference cost.
- **Safe activity:** A concise activity summary is derived only from allowlisted returned audit-event tool names and statuses. Unknown events and unsupported statuses are omitted; raw tool inputs/outputs, retrieved evidence text, system prompts, and hidden reasoning are not rendered.
- **HITL:** The returned action summary is shown in plain language. The action remains pending until the user explicitly approves or rejects it through the existing resolution endpoint.
- **Shopping totals:** Only a `confirm_basket_plan` payload with a non-empty string amount (`estimated_total`, falling back to `total_cost`) and a non-empty string `currency` produces a total card. Both strings are rendered unchanged; the browser performs no parsing, currency conversion, arithmetic, or inference.

## Admin technical views

1. **Agent & HITL (`AgentHitlView.tsx`):** Sends prompts to `POST /v1/agent/ask`. When a mutating tool (`confirm_basket_plan` or `update_household_preference`) requires confirmation, `HttpHitlManager` pauses the agent run and returns `status: "awaiting_hitl"`. The existing technical confirmation dialog calls `POST /v1/agent/hitl/resolve` to resume or cancel the mutation.
2. **Basket Split (`BasketSplitView.tsx`):** Submits the shopping list to `POST /v1/analytics/basket-split` and renders backend-provided allocations, `total_cost`, `currency`, savings, and unavailable-item warnings.
3. **Ingest (`IngestView.tsx`):** Submits receipt/promo text with optional source and validity metadata to `POST /v1/ingest`, displaying inserted counts, skipped duplicates, and extracted observations.
4. **Evidence & History (`EvidenceHistoryView.tsx`):** Runs hybrid dense + lexical search (`POST /v1/evidence/search`) with category/merchant/`top_k` filters, and loads item price history, spike alerts, and replenishment cadence.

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
