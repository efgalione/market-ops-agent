# Phase 3A: Deterministic Analytics & FastAPI REST Bridge Guide

This guide documents the Phase 3A deterministic analytics engine (`market_ops_ingestion.analytics`) and FastAPI REST bridge (`market_ops_ingestion.api`), the AI engineering patterns they enforce, and how to run and verify them locally.

---

## 1. Architecture & Service Boundary

Phase 3A establishes a strict HTTP/JSON boundary between the Python data/math layer and the upcoming TypeScript Strands Agent (Phase 3B).

```mermaid
flowchart LR
    Client["Phase 3B Strands Agent (TS)<br/>or Postman / Swagger UI"] -->|"JSON + Strict Pydantic v2"| API["FastAPI + Uvicorn<br/>(services/ingestion/api)"]

    subgraph Analytics["Deterministic Engine (Zero LLM)"]
        API --> Hist["get_price_history<br/>(Decimal stats)"]
        API --> Split["compute_basket_split<br/>(Greedy merchant cap)"]
        API --> Spike["flag_price_spike<br/>(Rolling median check)"]
    end

    API -->|"POST /v1/evidence/search"| RAG["HybridEvidenceRetriever<br/>(Phase 2B Dense + BM25 + RRF)"]

    Analytics -->|"AnalyticsRepositoryProtocol"| PG["PostgreSQL<br/>(canonical_items, price_observations)"]
    RAG -->|"PgvectorDocumentStore"| Vec["PostgreSQL + pgvector<br/>(haystack_price_documents)"]
```

---

## 2. Execution Flows

### Basket-Split Optimization Flow (`POST /v1/analytics/basket-split`)

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller / Agent
    participant API as FastAPI Bridge
    participant Eng as compute_basket_split
    participant Norm as Phase 1B normalize_unit_price
    participant DB as AnalyticsRepository

    C->>API: BasketSplitRequest (1..50 items, max_merchants 1..5)
    API->>Eng: Validate strict Pydantic (extra="forbid", no float)
    loop Each requested item
        Eng->>DB: Resolve canonical_item & observations in lookback_days
        alt Missing item or no active observations
            Eng-->>Eng: Append to uncovered_items (never guess)
        else Valid observations found
            Eng->>Norm: Normalize latest per merchant to requested unit (Decimal)
        end
    end
    Eng->>Eng: Assign cheapest merchant per item (apply greedy cap if > max_merchants)
    Eng->>Eng: Compute single_merchant_baseline & estimated_savings
    API-->>C: 200 OK (BasketSplitResult)
```

### Rolling-Window Price Spike Flow (`POST /v1/analytics/price-spike`)

```mermaid
flowchart LR
    Q["PriceSpikeQuery<br/>(lookback_days, threshold=0.20, min_points=3)"] --> Fetch["Fetch observations in window"]
    Fetch --> Split["Latest obs vs prior baseline obs"]
    Split --> Check{"prior_count >= min_baseline_points?"}
    Check -->|No| Insuff["status='insufficient_data'<br/>is_spike=False"]
    Check -->|Yes| Med["Compute Decimal baseline_median<br/>& delta_pct = (latest - median) / median"]
    Med --> Thresh{"delta_pct >= threshold?"}
    Thresh -->|Yes| Spike["status='spike'<br/>is_spike=True"]
    Thresh -->|No| Ok["status='ok'<br/>is_spike=False"]
```

---

## 3. AI Engineering Patterns Applied

| Pattern | Implementation in Phase 3A | Why It Matters |
| :--- | :--- | :--- |
| **Deterministic vs. Probabilistic Boundary** | All unit normalization, medians, basket splits, and spike thresholds run in pure Python + `Decimal` (`analytics/engine.py`). | The LLM never performs arithmetic or invents prices. |
| **Bounded Service Boundary** | FastAPI endpoints enforce hard caps (`top_k <= 20`, `items <= 50`, `limit <= 200`, `max_merchants <= 5`). | Prevents raw SQL access or unbounded database dumps into the agent context window. |
| **Strict Runtime Contracts** | Pydantic v2 models use `extra="forbid"`, `frozen=True`, and reject `float`/`bool` inputs. | Invalid tool arguments fail fast with HTTP `422`; domain errors map cleanly to `404` (`ItemNotFoundError`) and `400` (`PricingError`). |
| **Explicit Insufficient-Evidence Signals** | Missing basket items go to `uncovered_items`; sparse spike history returns `status="insufficient_data"`. | Eliminates silent fallbacks and gives the agent grounded signals to explain gaps honestly. |
| **Protocol-Adapter Decoupling** | `AnalyticsRepositoryProtocol` separates SQL (`PsycopgAnalyticsRepository`) from tests (`InMemoryAnalyticsRepository`). | Enables fast, deterministic CI unit and `TestClient` suites without a live database. |

---

## 4. Running Locally & Testing with Postman

Start PostgreSQL, load `.env`, and start **Uvicorn** from the repository root:

```bash
docker compose up -d
set -a && source .env && set +a
uv run --project services/ingestion uvicorn market_ops_ingestion.api.app:app --reload --reload-dir services/ingestion/src --port 8000
```

- **Swagger UI:** `http://127.0.0.1:8000/docs`
- **OpenAPI JSON (Postman Import):** `http://127.0.0.1:8000/openapi.json` (in Postman: *Import* → paste URL)
- **In-Process Smoke Script:**
  ```bash
  uv run --project services/ingestion python services/ingestion/examples/analytics_api_smoke.py
  ```

### Verifying Smoke Output in PostgreSQL

```bash
# Inspect observations backing price-history, basket-split, and price-spike
docker compose exec postgres psql -U market_ops -d market_ops -c "
SELECT ci.canonical_name, po.merchant, po.observed_at, po.total_price, po.quantity, po.unit, po.currency
FROM price_observations po
JOIN canonical_items ci ON ci.id = po.canonical_item_id
ORDER BY po.observed_at DESC
LIMIT 20;
"
```
