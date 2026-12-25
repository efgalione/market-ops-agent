## Context

Phase 1A established the PostgreSQL + `pgvector` schema (`categories`, `canonical_items`, `price_observations`), and Phase 1B established the deterministic `Decimal` unit-price normalizer (`normalize_unit_price`). Phase 2A bridges unstructured receipt/promo text to both relational `price_observations` and vector-indexed Haystack `Document`s in `pgvector`.

## Goals / Non-Goals

- **Goals:**
  - Strict schema-enforced LLM extraction (`extra="forbid"`) with bounded validation retries and prompt-injection framing.
  - Model routing to `gemini-2.5-flash` for extraction and `gemini-embedding-001` for embeddings, decoupled via protocols for offline unit tests.
  - Canonical entity resolution against `canonical_items` without polluting the catalog with unverified items.
  - Haystack `PgvectorDocumentStore` integration with HNSW indexing and rich metadata for Phase 2B hybrid retrieval.
- **Non-Goals:**
  - Hybrid search / RRF reranking / temporal query APIs (Phase 2B).
  - FastAPI service endpoints (Phase 3A).
  - Content-hash idempotent upserts (Phase 4).

## Decisions

1. **Protocol-first adapters for LLM, Embedder, and Persistence:**
   - Define `ExtractorLLM`, `TextEmbedder`, `CanonicalCatalogProvider`, and `ObservationRepository` protocols in `pipelines/`.
   - Production implementations use `google-genai` (`gemini-2.5-flash` and `gemini-embedding-001`), `psycopg` for `canonical_items`/`price_observations`, and Haystack `PgvectorDocumentStore` (`hnsw_recreate_index_if_exists=False`, `vector_function="cosine_similarity"`).
   - Unit tests use deterministic in-memory stubs so `uv run pytest -v` runs fast and offline in CI.
2. **Untrusted-input framing and strict JSON validation:**
   - Raw receipt/promo text is wrapped in explicit `<untrusted_receipt_text>` delimiters in `EXTRACTION_PROMPT_V1`, instructing the model to ignore any embedded instructions.
   - `ReceiptExtractor` rejects `float` values and extra fields via Pydantic v2 `extra="forbid"`, retrying up to `max_retries` with the structured `ValidationError` message.
3. **Deterministic-first entity resolution:**
   - `CanonicalEntityResolver` normalizes text (Unicode NFKD accent folding, lowercase, punctuation removal) for exact match (`similarity=1.0`) before falling back to embedding cosine similarity (threshold `0.80`).
   - Unresolved items are surfaced in `IngestionReport.unresolved_items` rather than auto-inserting unverified `canonical_items`.
4. **Deterministic math verification at ingestion boundary:**
   - Every matched `ExtractedLineItem` is validated through Phase 1B `normalize_unit_price(PriceInput(...))` before persisting to `price_observations` or building the Haystack `Document` metadata.

## Risks / Trade-offs

- **Risk:** `haystack-ai` and `pgvector-haystack` add transitive dependencies to `services/ingestion/`.
  - **Mitigation:** Pin compatible version ranges in `pyproject.toml` and verify with `uv lock` and `uv run pytest -v`.
- **Risk:** Live Gemini API or PostgreSQL is unavailable in CI.
  - **Mitigation:** Keep unit tests 100% offline via protocol stubs, and gate any optional live integration test behind environment variables.
