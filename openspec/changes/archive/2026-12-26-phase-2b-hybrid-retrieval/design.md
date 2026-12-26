## Context

Phase 2A established the `PgvectorDocumentStore` index (`haystack_documents` table with 768-dim cosine HNSW vector index and PostgreSQL `tsvector` keyword support) and `GeminiTextEmbedder` (`gemini-embedding-001`). Phase 2B adds the read/query path on top of that store without introducing LLM reasoning or REST/agent layers.

## Goals / Non-Goals

- **Goals:**
  - Provide a clean, protocol-driven `HybridEvidenceRetriever` testable with pure in-memory fakes (no DB or network required for unit tests).
  - Support exact metadata filtering (`category_slug`, `merchant`, `channel`, `source_type`, `currency`, `observed_at` range) and strict temporal validity (`valid_from` / `valid_to` vs. `as_of`).
  - Fuse dense vector and lexical `tsvector`/BM25 candidate lists deterministically using weighted RRF (`k=60`).
  - Expose production Haystack adapters (`PgvectorEmbeddingRetriever` + `PgvectorKeywordRetriever`) for local smoke verification and Phase 3A reuse.
- **Non-Goals:**
  - No LLM calls during retrieval (only query embedding via `GeminiTextEmbedder`).
  - No FastAPI endpoints (Phase 3A) or Strands Agent tools (Phase 3B).

## Decisions

1. **Protocol-based retriever boundaries (`retrieval/hybrid.py`):**
   - Define `QueryEmbedderProtocol`, `DenseRetrieverProtocol`, and `LexicalRetrieverProtocol` so `HybridEvidenceRetriever` is decoupled from live PostgreSQL and Gemini HTTP calls in unit tests.
   - Fetch an internal candidate pool of `max(top_k * 3, 20)` from each retriever before RRF fusion and `top_k` truncation so overlapping documents are properly surfaced.

2. **Two-stage metadata & temporal filtering (`retrieval/filters.py`):**
   - Translate `RetrievalFilters` into Haystack filter dicts (`operator: "AND"`, `conditions: [...]`) pushed down to `PgvectorDocumentStore` (`$in`, `$eq`, `$gte`, `$lte`, and `$or` with `None` for `valid_from` / `valid_to`).
   - Also apply an explicit, pure-Python `passes_filters(meta, filters, as_of)` post-filter guard after retrieval. This guarantees identical temporal-validity and metadata semantics across both production pgvector queries and unit-test fakes, and protects against edge cases in ISO timestamp string vs. `datetime` metadata serialization.

3. **Deterministic RRF fusion & tie-breaking:**
   - Use 1-indexed ranks (`1, 2, ...`) from each retriever's returned order, deduplicated by `document.id`.
   - Compute `score = w_dense / (60 + r_dense) + w_lexical / (60 + r_lexical)`.
   - Sort by `(-score, -observed_at.timestamp(), document_id)` for deterministic, reproducible ordering.

4. **Module placement:**
   - Place Phase 2B code under `services/ingestion/src/market_ops_ingestion/retrieval/` (`models.py`, `filters.py`, `hybrid.py`, `adapters.py`, `__init__.py`) and tests under `services/ingestion/tests/retrieval/`.
   - Reuse `GeminiTextEmbedder` and `PgvectorDocumentStore` settings from `market_ops_ingestion.pipelines.adapters`.

## Risks / Trade-offs

- **Haystack `PgvectorDocumentStore` filter syntax on nullable timestamps:** Some versions of `pgvector-haystack` serialize `None` metadata fields differently in JSONB filters; having both the pushdown Haystack filter and the deterministic Python `passes_filters` guard ensures correctness without silent stale-promo leaks.
- **Candidate pool size:** If `top_k * 3` is too small on heavily filtered datasets, valid items could be missed before post-filtering; fetching `max(top_k * 3, 20)` balances recall and latency for household-scale catalogs.
