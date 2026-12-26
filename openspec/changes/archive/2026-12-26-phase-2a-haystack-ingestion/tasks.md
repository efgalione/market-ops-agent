## 1. Dependencies & Package Scaffolding

- [x] 1.1 Add `haystack-ai`, `pgvector-haystack`, `google-genai`, and `psycopg[binary]` to `services/ingestion/pyproject.toml` and refresh `uv.lock`
- [x] 1.2 Create `services/ingestion/src/market_ops_ingestion/pipelines/` package (`__init__.py`, `exceptions.py`, `models.py`, `prompts.py`)

## 2. Extraction, Resolution & Haystack Pipeline

- [x] 2.1 Implement `ReceiptExtractor` in `pipelines/extractor.py` with `EXTRACTION_PROMPT_V1`, model routing (`gemini-2.5-flash`), and bounded validation retries
- [x] 2.2 Implement `CanonicalEntityResolver` in `pipelines/resolver.py` (deterministic normalization + embedding similarity fallback, unresolved candidate reporting)
- [x] 2.3 Implement Haystack `IngestionPipeline`, `PgvectorDocumentStore` HNSW factory, and `GeminiTextEmbedder` / `ObservationRepository` adapters in `pipelines/pipeline.py` and `pipelines/adapters.py`

## 3. Fixtures, Unit Tests & CI Verification

- [x] 3.1 Add messy regional receipt and promo text fixtures in `services/ingestion/tests/fixtures/`
- [x] 3.2 Add offline unit tests covering strict schema validation, retry recovery/exhaustion, prompt-injection resilience, entity resolution, unit-price verification, and Haystack document/metadata generation
- [x] 3.3 Run `uv run pytest -v`, `uv run ruff check .`, `uv run ruff format --check .`, and `openspec validate --all --strict --no-interactive` with zero warnings
