# Phase 3A: Deterministic Analytics Engine & FastAPI REST Bridge

## Why

Phase 1B established deterministic `Decimal` unit-price normalization (`pricing/`), and Phase 2B established metadata-filtered hybrid retrieval (`retrieval/`). However, the upcoming TypeScript Strands Agent (Phase 3B) cannot directly import Python packages or run SQL/Haystack queries, and the system still lacks the deterministic analytical functions required to answer price-history, basket-optimization, and price-anomaly questions without delegating arithmetic to an LLM.

## What Changes

- **Deterministic Analytics Engine (`services/ingestion/src/market_ops_ingestion/analytics/`):**
  - `get_price_history`: Resolves a canonical item (`id` or `canonical_name`), normalizes historical observations using Phase 1B `normalize_unit_price` (`Decimal` arithmetic), and computes chronological price series plus summary statistics (`min_unit_price`, `max_unit_price`, `median_unit_price`, `latest_unit_price`, `observation_count`).
  - `compute_basket_split`: Given a bounded shopping basket (`1..50` items with desired `quantity` and `unit`), finds the latest valid normalized unit price per `(item, merchant)` within a lookback window, assigns each covered item to its cheapest merchant (with a deterministic greedy merchant-cap heuristic when `max_merchants` is constrained), computes `total_cost`, `single_merchant_baseline`, and `estimated_savings`, and explicitly reports `uncovered_items`.
  - `flag_price_spike`: Compares the latest normalized unit price against the median of prior observations in a rolling baseline window, returning `"spike"`, `"ok"`, or `"insufficient_data"` without guessing.
- **FastAPI REST Bridge (`services/ingestion/src/market_ops_ingestion/api/`):**
  - Clean HTTP/JSON service boundary exposing both deterministic analytics and Phase 2B `HybridEvidenceRetriever` (`POST /v1/evidence/search`) with strict Pydantic v2 contracts (`extra="forbid"`), bounded result/item budgets, and structured HTTP error mapping.
- **Packaging & Dependencies:**
  - Add `fastapi` and `uvicorn[standard]` (plus `httpx` in `dev`) to `services/ingestion/pyproject.toml`.

## Capabilities

### New Capabilities
- `deterministic-analytics`: Pure `Decimal` price-history aggregation, multi-merchant basket-split optimization, and rolling-window price-spike detection backed by a repository protocol and PostgreSQL (`psycopg`) adapter.
- `api-bridge`: FastAPI REST service exposing health checks, bounded hybrid evidence search, and deterministic analytics endpoints for consumption by the Phase 3B TypeScript agent.

### Modified Capabilities
- *(None — Phase 1B `deterministic-pricing` and Phase 2B `hybrid-retrieval` are reused via their public APIs without modifying their specs.)*

## Non-Goals

- TypeScript Strands Agent CLI, Zod tool definitions, audit hooks, and HITL confirmation gates (Phase 3B).
- Purchase cadence detection, preference memory, and idempotent content-hash re-ingestion (Phase 4).
- Golden dataset and offline LLM-as-a-Judge evaluation harness (Phase 5).

## Impact

- New Python modules under `services/ingestion/src/market_ops_ingestion/analytics/` and `services/ingestion/src/market_ops_ingestion/api/`.
- New unit and API `TestClient` test suites under `services/ingestion/tests/analytics/` and `services/ingestion/tests/api/`.
- Updated `services/ingestion/pyproject.toml` and `services/ingestion/uv.lock`.
