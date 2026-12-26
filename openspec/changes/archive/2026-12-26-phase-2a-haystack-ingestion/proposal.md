## Why

Household receipts, supermarket catalogs, and promotional flyers arrive as messy, unstructured text with inconsistent abbreviations, currencies, pack sizes, and validity dates. Without a strict extraction, validation, and entity-resolution pipeline, noisy or malformed data cannot safely enter `price_observations` or `pgvector`.

## What Changes

- Add `services/ingestion/src/market_ops_ingestion/pipelines/` implementing the Phase 2A Haystack ingestion pipeline:
  - Strict Pydantic v2 extraction contracts (`extra="forbid"`, `frozen=True`) for unstructured receipts and promos.
  - Versioned extraction prompts (`EXTRACTION_PROMPT_V1`) with untrusted-input delimiters and model routing to `gemini-2.5-flash` (plus clean protocol adapters for offline testing).
  - Bounded validation-retry extractor (`ReceiptExtractor`) that feeds Pydantic `ValidationError` details back to the LLM up to `max_retries`.
  - Canonical entity resolution (`CanonicalEntityResolver`) matching `raw_item_name` to `canonical_items` via deterministic normalization first and embedding/similarity fallback, flagging unresolved items instead of auto-creating dirty canonicals.
  - Haystack `Pipeline` (`PgvectorDocumentStore` with `gemini-embedding-001` and HNSW vector indexing) that validates unit math via Phase 1B `normalize_unit_price`, persists `price_observations` to PostgreSQL, and indexes chunked evidence documents with structured metadata.
- Update `services/ingestion/pyproject.toml` with Haystack (`haystack-ai`, `pgvector-haystack`), `google-genai`, and `psycopg[binary]` dependencies.
- Add offline unit tests and messy regional receipt/promo fixtures in `services/ingestion/tests/`.

## Non-Goals

- Hybrid retrieval, RRF reranking, and temporal query filtering (Phase 2B).
- FastAPI REST endpoints and analytics (`get_price_history`, `compute_basket_split`, `flag_price_spike`) (Phase 3A).
- Content-hash idempotent re-ingestion / upserts (Phase 4).

## Capabilities

### New Capabilities
- `ingestion-pipeline`: Structured LLM extraction with validation retries, canonical entity resolution, unit-math verification, PostgreSQL observation persistence, and Haystack `PgvectorDocumentStore` HNSW indexing.

### Modified Capabilities
- None.

## Impact

- `services/ingestion/pyproject.toml` and `services/ingestion/uv.lock`
- `services/ingestion/src/market_ops_ingestion/pipelines/`
- `services/ingestion/tests/`
