# api-bridge Specification

## Purpose

Exposes a bounded, schema-validated FastAPI REST boundary over both the Phase 2B Haystack hybrid retrieval service and the Phase 3A deterministic analytics engine for consumption by the Phase 3B TypeScript agent.

## ADDED Requirements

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
