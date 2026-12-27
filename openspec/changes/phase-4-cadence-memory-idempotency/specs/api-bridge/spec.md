## ADDED Requirements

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
