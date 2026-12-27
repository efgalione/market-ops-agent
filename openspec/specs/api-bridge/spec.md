# api-bridge Specification

## Purpose

Exposes a bounded, schema-validated FastAPI REST boundary over both the Phase 2B Haystack hybrid retrieval service and the Phase 3A deterministic analytics engine for consumption by the Phase 3B TypeScript agent.

## Requirements

### Requirement: Health and Service Readiness Endpoint
The FastAPI application SHALL expose `GET /health` returning HTTP `200` with a strict JSON payload `{"status": "ok", "db_configured": <bool>, "retriever_configured": <bool>}`.

#### Scenario: Health check reports configuration state
- **WHEN** a client sends `GET /health`
- **THEN** the service responds with HTTP `200` and boolean flags indicating whether the analytics repository and hybrid retriever are configured

### Requirement: Bounded Hybrid Evidence Search Endpoint
The FastAPI application SHALL expose `POST /v1/evidence/search` accepting `EvidenceQuery` (Pydantic `extra="forbid"`, `1 <= top_k <= 20`) and returning `HybridRetrievalResult`. Requests that fail validation MUST return HTTP `422`.

#### Scenario: Valid search request delegates to HybridEvidenceRetriever
- **WHEN** a client sends `POST /v1/evidence/search` with a valid `EvidenceQuery`
- **THEN** the endpoint returns HTTP `200` with `HybridRetrievalResult` bounded to `top_k` items

#### Scenario: Unconfigured retriever returns HTTP 503
- **WHEN** `POST /v1/evidence/search` is called while no `HybridEvidenceRetriever` is configured in application state
- **THEN** the endpoint returns HTTP `503` with a structured error detail

### Requirement: Replenishment Cadence Endpoint
The FastAPI application SHALL expose `POST /v1/analytics/cadence` accepting `CadenceQuery` (Pydantic `extra="forbid"`) and returning `CadenceResult`. Domain errors (`ItemNotFoundError` → `404`, `RepositoryUnavailableError` / unconfigured repository → `503`) MUST follow the existing deterministic error mapping.

#### Scenario: Valid cadence request returns deterministic cadence result
- **WHEN** a client sends `POST /v1/analytics/cadence` with a valid `CadenceQuery`
- **THEN** the endpoint returns HTTP `200` with `CadenceResult`

### Requirement: Household Preference Memory Endpoints
The FastAPI application SHALL expose:
- `GET /v1/preferences` accepting bounded query filters (`pref_type`, `category_slug`, `canonical_item_id`, `limit`) and returning `PreferenceListResult`
- `POST /v1/preferences` accepting `PreferenceUpsertRequest` and returning the persisted `HouseholdPreference`
- `DELETE /v1/preferences/{pref_key}` deleting the matching preference and returning HTTP `200` with `{"deleted": true, "pref_key": "<key>"}` (or HTTP `404` if not found)

#### Scenario: Preference CRUD endpoints validate inputs and map missing keys to 404
- **WHEN** a client sends `DELETE /v1/preferences/nonexistent_key`
- **THEN** the endpoint returns HTTP `404`
- **WHEN** a client sends `POST /v1/preferences` with an invalid `pref_type` or extra fields
- **THEN** FastAPI returns HTTP `422`

### Requirement: Deterministic Analytics Endpoints
The FastAPI application SHALL expose:
- `POST /v1/analytics/price-history` accepting `PriceHistoryQuery` and returning `PriceHistoryResult`
- `POST /v1/analytics/basket-split` accepting `BasketSplitRequest` and returning `BasketSplitResult`
- `POST /v1/analytics/price-spike` accepting `PriceSpikeQuery` and returning `PriceSpikeResult`

#### Scenario: Domain errors map to deterministic HTTP status codes
- **WHEN** an analytics endpoint raises `ItemNotFoundError`
- **THEN** the API returns HTTP `404`
- **WHEN** an analytics endpoint raises `IncompatibleUnitError`, `CurrencyMismatchError`, or `PricingError`
- **THEN** the API returns HTTP `400`
- **WHEN** the analytics repository is unavailable or unconfigured
- **THEN** the API returns HTTP `503`

### Requirement: Idempotent Text Ingestion Endpoint
The FastAPI application SHALL expose `POST /v1/ingest` accepting `IngestTextRequest` (Pydantic `extra="forbid"` with `raw_text`, `source_type`, optional `merchant`, `valid_from`, `valid_to`) and returning `IngestTextResult` (`inserted_count`, `skipped_duplicate_count`, `observations`, `content_hash`). When the ingestion service is not configured in application state, the endpoint MUST return HTTP `503`.

#### Scenario: Valid ingestion request returns extraction and deduplication counts
- **WHEN** a client sends `POST /v1/ingest` with a valid `IngestTextRequest`
- **THEN** the endpoint delegates to the configured ingestion service and returns HTTP `200` with `IngestTextResult`

#### Scenario: Unconfigured ingestion service returns HTTP 503
- **WHEN** `POST /v1/ingest` is called while no ingestion service is configured in application state
- **THEN** the endpoint returns HTTP `503` with a structured error detail

### Requirement: CORS Middleware for Browser Clients
The FastAPI application SHALL configure `CORSMiddleware` for configured frontend origins (defaulting to `http://localhost:5173` and `http://127.0.0.1:5173`, overridable via `CORS_ALLOW_ORIGINS`), allowing standard REST methods and exposing the `X-Trace-Id` response header.

#### Scenario: Browser preflight and trace header exposure succeed
- **WHEN** a browser client from an allowed origin sends an `OPTIONS` preflight or `POST` request
- **THEN** the response includes `Access-Control-Allow-Origin` and `Access-Control-Expose-Headers: X-Trace-Id`
