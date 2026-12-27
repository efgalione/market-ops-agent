# api-bridge Specification Delta

## ADDED Requirements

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
