# web-ui Specification

## Purpose

Provides an interactive React + TypeScript + Tailwind CSS web application (`services/web/`) for household receipt/promo ingestion, hybrid unit-price evidence search, price history and spike inspection, basket split visualization, and Human-in-the-Loop (HITL) agent confirmation flows.

## ADDED Requirements

### Requirement: Strict Separation of Deterministic Math from UI Rendering
The React frontend SHALL NOT perform unit-price normalization, rolling-window spike detection, cadence math, or basket-total/savings arithmetic using JavaScript numbers or floats. All monetary amounts, quantities, and unit prices MUST be rendered verbatim from backend string/`Decimal` responses.

#### Scenario: Basket split totals and unit prices render backend values verbatim
- **WHEN** `POST /v1/analytics/basket-split` returns merchant subtotals, unit prices, and `estimated_savings`
- **THEN** the UI displays those exact backend-formatted values and currency codes without recomputing totals in JavaScript

### Requirement: Receipt and Promo Ingestion View
The React frontend SHALL provide an Ingest view that submits raw receipt or promotional text with optional source metadata (`source_type`, `merchant`, `valid_from`, `valid_to`) to `POST /v1/ingest`, validates non-empty input before dispatch, and displays extracted observations, normalized unit prices, duplicate-skip counts (`content_hash` idempotency), and the response `X-Trace-Id`.

#### Scenario: Submitting receipt text displays extraction and idempotency summary
- **WHEN** a user submits valid receipt text in the Ingest view
- **THEN** the UI calls `POST /v1/ingest` and renders the count of inserted observations, skipped duplicates, extracted item rows, and `X-Trace-Id`

#### Scenario: Empty ingestion input is rejected client-side
- **WHEN** a user attempts to submit blank receipt text
- **THEN** the UI displays a validation message and does not send an HTTP request

### Requirement: Evidence Search, Price History, Spike, and Cadence View
The React frontend SHALL provide an Evidence & History view supporting:
- Hybrid search via `POST /v1/evidence/search` with optional `category_slug`, `merchant`, `valid_at`, and `top_k` filters
- XSS-safe plain-text rendering of untrusted retrieved snippets (never `dangerouslySetInnerHTML`)
- Price history inspection via `POST /v1/analytics/price-history`, price-spike alerts via `POST /v1/analytics/price-spike`, and replenishment cadence via `POST /v1/analytics/cadence`

#### Scenario: Evidence search renders bounded, XSS-safe results
- **WHEN** a user searches for `"yerba mate"` and the backend returns retrieved snippets containing HTML or script-like strings
- **THEN** the UI renders the snippets as escaped plain text alongside merchant, unit price, and score metadata

#### Scenario: Item selection displays history, spike alert, and cadence
- **WHEN** a user queries price history for a canonical item
- **THEN** the UI displays the chronological unit-price observations, any active spike alert badge, and the detected replenishment cadence when available

### Requirement: Interactive Basket Split Visualization
The React frontend SHALL provide a Basket Split view where users can add or remove canonical items and quantities, select `max_merchants` and `currency`, submit to `POST /v1/analytics/basket-split`, and inspect per-merchant item assignments, subtotals, total cost, savings, and missing-item warnings.

#### Scenario: Basket split renders per-merchant allocation and unavailable items
- **WHEN** the user submits a basket of items and `POST /v1/analytics/basket-split` returns merchant allocations and `unavailable_items`
- **THEN** the UI renders one card per assigned merchant with its line items and subtotal, plus a warning list for unavailable items

### Requirement: Agent Chat and Browser HITL Confirmation Flow
The React frontend SHALL provide an Agent & HITL view that sends prompts to `POST /v1/agent/ask`, displays the agent response and `X-Trace-Id`, and renders an interactive **HITL Approval Card** whenever `pendingHitl` is returned, allowing the user to explicitly Approve or Reject via `POST /v1/agent/hitl/resolve`.

#### Scenario: Pending HITL action pauses for explicit user decision
- **WHEN** the agent proposes a mutating action (`confirm_basket_plan` or `update_household_preference`) and returns `pendingHitl`
- **THEN** the UI displays the action name, target summary, and Approve/Reject buttons, and only completes or cancels the action after the user clicks one

### Requirement: Resilient Degraded and Error States
The React frontend SHALL handle HTTP `400`, `404`, `422`, `503`, and network errors gracefully in every view, displaying an accessible alert banner with the error detail and `X-Trace-Id` (when present) without crashing the application.

#### Scenario: Backend 503 displays recoverable error banner
- **WHEN** any backend endpoint returns HTTP `503 Service Unavailable`
- **THEN** the UI renders a visible error alert with the backend detail and allows the user to retry
