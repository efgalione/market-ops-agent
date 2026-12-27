# agent-harness Specification Delta

## ADDED Requirements

### Requirement: HTTP Server Mode with Async HITL Resolution
The TypeScript agent service (`services/agent/`) SHALL expose an HTTP server (`npm run serve`, default port `3001`) with `GET /health`, `POST /v1/agent/ask`, and `POST /v1/agent/hitl/resolve` using Zod `.strict()` request validation and an async HITL gate for browser-based approval or rejection.

#### Scenario: Browser ask pauses on HITL and resumes on explicit approval
- **WHEN** a client sends `POST /v1/agent/ask` that triggers a HITL-gated tool (`confirm_basket_plan` or `update_household_preference`)
- **THEN** the server responds with `status: "awaiting_hitl"` and a `requestId`, and only executes the underlying mutation when `POST /v1/agent/hitl/resolve` is called with `approved: true`

#### Scenario: Unknown HITL requestId returns HTTP 404
- **WHEN** a client sends `POST /v1/agent/hitl/resolve` with an unknown `requestId`
- **THEN** the server returns HTTP `404` with a structured error payload
