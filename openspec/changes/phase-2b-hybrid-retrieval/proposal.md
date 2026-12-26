## Why

Phase 2A indexes resolved `IngestedObservation` documents into `PgvectorDocumentStore` with 768-dimensional `gemini-embedding-001` vectors and structured metadata (`category_slug`, `merchant`, `channel`, `source_type`, `observed_at`, `valid_from`, `valid_to`, `currency`, `normalized_unit_price`). However, there is no retrieval layer yet to query this evidence. Pure dense similarity search struggles with exact product, brand, or merchant tokens (for example, `"Lavandina Ayudin 2L"` or `"Feria"`), and unfiltered queries risk surfacing expired promotions (`valid_to < as_of`) or mismatched categories and currencies.

## What Changes

- Introduce strict Pydantic v2 retrieval contracts (`RetrievalFilters`, `EvidenceQuery`, `RetrievedEvidence`, `HybridRetrievalResult`) with `extra="forbid"` and `frozen=True`.
- Add deterministic Haystack metadata filter translation for `category_slug`, `merchant`, `channel`, `source_type`, `currency`, and `observed_at` bounds, plus temporal validity filtering (`valid_from` / `valid_to` evaluated against an explicit `as_of` UTC timestamp unless `include_expired=True`).
- Implement `HybridEvidenceRetriever` combining dense vector retrieval and lexical (`tsvector`/BM25) retrieval via weighted Reciprocal Rank Fusion (RRF, `k=60`) with deterministic tie-breaking and bounded `top_k` (`1..20`) enforcement.
- Add production Haystack adapters (`PgvectorEmbeddingRetriever` and `PgvectorKeywordRetriever`) sharing the Phase 2A `PgvectorDocumentStore` configuration and `GeminiTextEmbedder`, plus a local `examples/search_smoke.py` script.
- Add comprehensive unit tests covering contract validation, filter translation, temporal validity edge cases, RRF math, tie-breaking, and empty/disjoint result sets.

## Non-Goals

- FastAPI REST endpoints and deterministic analytics (`get_price_history`, `compute_basket_split`, `flag_price_spike`) — deferred to Phase 3A.
- TypeScript Strands Agent tools, context budgets, and HITL hooks — deferred to Phase 3B.
- External cross-encoder reranking API calls; weighted RRF is the fusion mechanism for Phase 2B.

## Capabilities

### New Capabilities
- `hybrid-retrieval`: Metadata-filtered hybrid dense + lexical retrieval with temporal validity enforcement and deterministic RRF fusion over `PgvectorDocumentStore`.

### Modified Capabilities
- None.

## Impact

- Adds a new `retrieval` module under `services/ingestion/src/market_ops_ingestion/retrieval/` and unit tests under `services/ingestion/tests/retrieval/`.
- Reuses `PgvectorDocumentStore` and `GeminiTextEmbedder` from `market_ops_ingestion.pipelines.adapters` without modifying Phase 1A/1B/2A schemas or deterministic pricing math.
