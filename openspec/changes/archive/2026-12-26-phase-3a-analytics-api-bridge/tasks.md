# Phase 3A Implementation Tasks

## 1. Dependencies & Package Setup
- [x] 1.1 Add `fastapi>=0.115,<1.0` and `uvicorn[standard]>=0.32,<1.0` to `services/ingestion/pyproject.toml` dependencies, and `httpx>=0.27,<1.0` to `dev` dependencies.
- [x] 1.2 Refresh `services/ingestion/uv.lock` with `uv lock` / `uv sync`.

## 2. Deterministic Analytics Engine (`market_ops_ingestion.analytics`)
- [x] 2.1 Create `analytics/exceptions.py` (`AnalyticsError`, `ItemNotFoundError`, `RepositoryUnavailableError`).
- [x] 2.2 Create `analytics/models.py` with strict Pydantic v2 models (`extra="forbid"`, `frozen=True`, `Decimal` fields) for repository records, queries, and results.
- [x] 2.3 Create `analytics/repository.py` with `AnalyticsRepositoryProtocol`, `InMemoryAnalyticsRepository`, and `PsycopgAnalyticsRepository`.
- [x] 2.4 Create `analytics/engine.py` implementing `get_price_history`, `compute_basket_split`, and `flag_price_spike`, plus `analytics/__init__.py`.

## 3. FastAPI REST Bridge (`market_ops_ingestion.api`)
- [x] 3.1 Create `api/app.py` with `create_app(...)`, `GET /health`, `POST /v1/evidence/search`, `POST /v1/analytics/price-history`, `POST /v1/analytics/basket-split`, `POST /v1/analytics/price-spike`, and structured exception handlers (`400`, `404`, `422`, `503`).
- [x] 3.2 Export public symbols in `api/__init__.py`.

## 4. Tests & Verification
- [x] 4.1 Add unit tests in `services/ingestion/tests/analytics/test_engine.py` covering `get_price_history`, `compute_basket_split` (savings, merchant cap, uncovered items, unit/currency errors), and `flag_price_spike` (spike, ok, insufficient_data).
- [x] 4.2 Add FastAPI `TestClient` tests in `services/ingestion/tests/api/test_endpoints.py` covering `/health`, `/v1/evidence/search`, `/v1/analytics/*`, validation `422`, domain `400`/`404`, and `503` unconfigured states.
- [x] 4.3 Run `uv run pytest -v`, `uv run ruff check .`, `uv run ruff format --check .`, and `openspec validate --all --strict --no-interactive` with zero warnings.
