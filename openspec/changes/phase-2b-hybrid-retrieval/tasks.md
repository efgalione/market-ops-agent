## 1. Retrieval Contracts & Filter Logic

- [ ] 1.1 Create `services/ingestion/src/market_ops_ingestion/retrieval/models.py` with strict Pydantic v2 models (`RetrievalFilters`, `EvidenceQuery`, `RetrievedEvidence`, `HybridRetrievalResult`) using `extra="forbid"` and `frozen=True`.
- [ ] 1.2 Create `services/ingestion/src/market_ops_ingestion/retrieval/filters.py` implementing Haystack metadata filter translation (`build_haystack_filters`) and deterministic post-filter verification (`passes_filters`), including `as_of` UTC resolution and `valid_from`/`valid_to` temporal validity.

## 2. Hybrid Retrieval & Production Adapters

- [ ] 2.1 Create `services/ingestion/src/market_ops_ingestion/retrieval/hybrid.py` implementing `HybridEvidenceRetriever` with `QueryEmbedderProtocol`, `DenseRetrieverProtocol`, `LexicalRetrieverProtocol`, weighted RRF (`k=60`), deterministic tie-breaking, and `top_k` bounding.
- [ ] 2.2 Create `services/ingestion/src/market_ops_ingestion/retrieval/adapters.py` wrapping `PgvectorEmbeddingRetriever` and `PgvectorKeywordRetriever` over `PgvectorDocumentStore` (reusing `GeminiTextEmbedder` from Phase 2A).
- [ ] 2.3 Export public retrieval types from `services/ingestion/src/market_ops_ingestion/retrieval/__init__.py` and add `services/ingestion/examples/search_smoke.py` for manual local verification.

## 3. Unit Tests & Verification

- [ ] 3.1 Add unit tests in `services/ingestion/tests/retrieval/test_models_and_filters.py` covering `EvidenceQuery` / `RetrievalFilters` validation errors, Haystack filter generation, and `valid_from`/`valid_to` vs. `as_of` edge cases (`include_expired=False` vs. `True`).
- [ ] 3.2 Add unit tests in `services/ingestion/tests/retrieval/test_hybrid_retriever.py` covering dense+lexical RRF scoring, disjoint vs. overlapping hits, deterministic tie-breaking, `top_k` truncation, and empty result handling.
- [ ] 3.3 Run `uv run pytest -v`, `uv run ruff check .`, `uv run ruff format --check .` in `services/ingestion/`, and `openspec validate --all --strict --no-interactive` with zero warnings.
