# Phase 3A Design: Deterministic Analytics & FastAPI Bridge

## Context

Phase 1B (`market_ops_ingestion.pricing`) provides `normalize_unit_price` with exact `Decimal` arithmetic, and Phase 2B (`market_ops_ingestion.retrieval`) provides `HybridEvidenceRetriever.search(EvidenceQuery)`. Phase 3A bridges these capabilities into a clean HTTP service for the TypeScript Strands Agent (Phase 3B) while introducing deterministic multi-observation analytics (`get_price_history`, `compute_basket_split`, `flag_price_spike`).

## Goals / Non-Goals

- **Goals:**
  - Keep 100% of arithmetic (`Decimal`), unit conversion, basket optimization, and anomaly detection deterministic and offline-testable.
  - Decouple SQL data access behind `AnalyticsRepositoryProtocol` so unit and `TestClient` tests run without PostgreSQL or Gemini API keys.
  - Provide a `PsycopgAnalyticsRepository` reading `categories`, `canonical_items`, and `price_observations` for production/local runtime.
  - Enforce strict Pydantic v2 (`extra="forbid"`) schemas at both the analytics and FastAPI boundaries.
- **Non-Goals:**
  - Agent orchestration, Zod schemas, HITL confirmation, or replenishment cadence modeling (Phases 3B and 4).

## Decisions

### 1. Protocol-Based Repository (`AnalyticsRepositoryProtocol`)
- **Decision:** Define a `Protocol` with `get_canonical_item(...)` and `list_price_observations(...)` returning typed `ObservationRecord` / `CanonicalItemRecord` objects, implemented by `PsycopgAnalyticsRepository` (for PostgreSQL) and `InMemoryAnalyticsRepository` (for deterministic tests).
- **Rationale:** Matches the protocol-adapter pattern established in Phases 2A and 2B, keeping SQL queries isolated from `Decimal` business logic.

### 2. Greedy Merchant-Cap Heuristic in `compute_basket_split`
- **Decision:** First assign every covered item to its cheapest merchant. If the resulting distinct merchant count exceeds `max_merchants`, iteratively drop the merchant whose removal causes the smallest total-cost increase (reassigning its items to the next-cheapest remaining merchant that covers them; if an item has no alternative among remaining merchants, that merchant cannot be dropped unless all items remain covered, falling back to selecting the best subset of size `max_merchants` over candidate merchants).
- **Rationale:** Deterministic, fast for `1..50` items, and guarantees exact `Decimal` totals without an external MILP solver dependency.

### 3. FastAPI Application Factory (`create_app`)
- **Decision:** Provide `create_app(analytics_repository=..., retriever=...)` plus a default `app` instance wired from environment variables (`DATABASE_URL`, `GEMINI_API_KEY`) when available, returning `503` cleanly when an optional backend is not configured.
- **Rationale:** Makes `fastapi.testclient.TestClient` tests trivial and deterministic while supporting `uvicorn market_ops_ingestion.api.app:app` locally.

## Risks / Trade-offs

- **Currency Mixing:** In multi-currency households (e.g., `UYU` and `USD`), mixing currencies in a single history or basket would produce invalid sums. We require a single currency per basket (`currency`, default `"UYU"`) and raise `CurrencyMismatchError` on un-filtered mixed-currency history.
