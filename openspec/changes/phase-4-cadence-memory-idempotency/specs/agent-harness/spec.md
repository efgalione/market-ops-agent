## ADDED Requirements

### Requirement: Bounded Cadence and Preference Memory Tools
The TypeScript Strands agent SHALL register three Zod-validated tools in `services/agent/src/tools/`: `get_replenishment_cadence` (calls `POST /v1/analytics/cadence`), `get_household_preferences` (calls `GET /v1/preferences` with context-budget limits), and `update_household_preference` (supports `upsert` or `delete` and MUST pass through `hitlGate` before calling `POST /v1/preferences` or `DELETE /v1/preferences/{pref_key}`).

#### Scenario: Preference mutation is blocked unless HITL confirms
- **WHEN** the agent invokes `update_household_preference` and the HITL gate rejects the action
- **THEN** no HTTP `POST` or `DELETE` request is sent to the FastAPI bridge, the audit log records the cancelled HITL decision, and the tool returns `{ approved: false, status: "cancelled" }`

#### Scenario: Agent system prompt incorporates preference and cadence guidance
- **WHEN** the agent plans a shopping basket or answers replenishment questions
- **THEN** the system prompt instructs the agent to check `get_household_preferences` and `get_replenishment_cadence` when relevant and never mutate preferences without `update_household_preference` HITL confirmation
