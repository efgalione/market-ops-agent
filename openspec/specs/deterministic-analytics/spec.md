# deterministic-analytics Specification

## Purpose

Provides deterministic `Decimal` analytics over canonical items and historical price observations—covering price history aggregation, multi-merchant basket-split optimization, and rolling-window price-spike detection—without using an LLM for arithmetic or business rules.

## Requirements

### Requirement: Strict Analytics Contracts and Decimal Arithmetic
The system SHALL define immutable Pydantic v2 models (`extra="forbid"`, `frozen=True`) for analytics inputs and outputs (`PriceHistoryQuery`, `PriceHistoryPoint`, `PriceHistoryResult`, `BasketItemRequest`, `BasketSplitRequest`, `BasketItemAllocation`, `BasketSplitResult`, `PriceSpikeQuery`, `PriceSpikeResult`). All monetary values, normalized unit prices, medians, totals, deltas, and savings MUST use `Decimal` arithmetic (never `float`) and reuse Phase 1B `normalize_unit_price`.

#### Scenario: Rejecting invalid query bounds or non-positive quantities
- **WHEN** a caller constructs `BasketSplitRequest` with `items=[]`, more than `50` items, `max_merchants=0`, or a `BasketItemRequest` with `quantity <= 0`
- **THEN** Pydantic raises `ValidationError` before any repository query or calculation executes

### Requirement: Price History Aggregation
`get_price_history` SHALL resolve a `canonical_item` by `canonical_item_id` or `canonical_name` (case-insensitive trimmed match), fetch observations within `[as_of - lookback_days, as_of]` (optionally filtered by `merchant` and `currency`), normalize each observation to the item's `default_unit`, order points chronologically by `observed_at` ascending, and compute `min_unit_price`, `max_unit_price`, `median_unit_price`, `latest_unit_price`, and `observation_count`.

#### Scenario: Unknown item raises ItemNotFoundError
- **WHEN** `get_price_history` is called for a `canonical_item_id` or `canonical_name` that does not exist in `canonical_items`
- **THEN** the engine raises `ItemNotFoundError`

#### Scenario: Empty observation window returns structured empty history
- **WHEN** `get_price_history` is called for an existing item with zero observations in the requested lookback window
- **THEN** it returns `PriceHistoryResult` with `points=()`, `observation_count=0`, and `None` summary statistics

#### Scenario: Mixed currencies in history raise CurrencyMismatchError
- **WHEN** matching observations for an item contain multiple currencies and no single `currency` filter was provided
- **THEN** the engine raises `CurrencyMismatchError` rather than mixing currencies in summary statistics

### Requirement: Deterministic Basket-Split Optimization
`compute_basket_split` SHALL select the latest valid observation per `(canonical_item, merchant)` within `[as_of - lookback_days, as_of]` matching `currency` and active `valid_from`/`valid_to` bounds, normalize to each requested `unit`, and minimize total cost subject to `max_merchants` (`1..5`) via a deterministic greedy heuristic. It MUST return `total_cost`, `single_merchant_baseline`, `estimated_savings`, and `uncovered_items`.

#### Scenario: Multi-merchant split yields deterministic savings over single-merchant baseline
- **WHEN** Merchant A is cheaper for Item 1 and Merchant B is cheaper for Item 2, and both merchants carry both items within the lookback window with `max_merchants >= 2`
- **THEN** `compute_basket_split` assigns Item 1 to Merchant A and Item 2 to Merchant B, sets `single_merchant_baseline` to the cheaper full-basket merchant, and returns `estimated_savings = single_merchant_baseline - total_cost > 0`

#### Scenario: Missing or expired item is reported in uncovered_items
- **WHEN** a requested item has no valid observation within the lookback window (or does not exist in the catalog)
- **THEN** that item is placed in `uncovered_items` and excluded from `allocations` and `total_cost`

#### Scenario: Incompatible unit dimension raises IncompatibleUnitError
- **WHEN** a caller requests an item in `kg` whose canonical/observed unit is `l`
- **THEN** `normalize_unit_price` raises `IncompatibleUnitError`

### Requirement: Rolling-Window Price Spike Detection
`flag_price_spike` SHALL compare the latest normalized unit price of a canonical item (optionally filtered by `merchant` and `currency`) against the median of prior observations in `[as_of - lookback_days, latest_observed_at)`. If prior points `< min_baseline_points` (default `3`), it MUST return `status="insufficient_data"` and `is_spike=False`; otherwise it computes `delta_pct` and sets `status="spike"` when `delta_pct >= spike_threshold_pct` (default `0.20`).

#### Scenario: Spike flagged when latest price meets or exceeds threshold
- **WHEN** prior baseline observations have median `100.00` (`count >= 3`) and the latest observation normalizes to `125.00` with `spike_threshold_pct=Decimal("0.20")`
- **THEN** `flag_price_spike` returns `is_spike=True`, `status="spike"`, and `delta_pct=Decimal("0.2500")`

#### Scenario: Insufficient baseline points prevents false spike alert
- **WHEN** fewer than `min_baseline_points` prior observations exist in the lookback window
- **THEN** `flag_price_spike` returns `is_spike=False`, `status="insufficient_data"`, and `baseline_median=None`

### Requirement: Deterministic Replenishment Cadence Detection
`detect_replenishment_cadence` SHALL resolve a `canonical_item` by `canonical_item_id` or `canonical_name` (case-insensitive trimmed match), fetch observations up to `as_of` within `lookback_days`, collapse multiple observations on the same UTC calendar date into single purchase events, and compute consecutive inter-purchase intervals in whole days using deterministic integer/`Decimal` arithmetic.

#### Scenario: Weekly and monthly cadences are classified deterministically
- **WHEN** a canonical item has purchase events spaced 7, 7, and 8 days apart (`median = 7`)
- **THEN** `detect_replenishment_cadence` returns `classification="weekly"`, `observed_median_days=Decimal("7")`, `effective_cadence_days=7`, and `next_expected_at = last_observed_at + 7 days`
- **WHEN** a canonical item has purchase events spaced 28, 30, and 32 days apart (`median = 30`)
- **THEN** `detect_replenishment_cadence` returns `classification="monthly"` and `effective_cadence_days=30`

#### Scenario: Same-day line items collapse into a single purchase event
- **WHEN** a canonical item has two observations on the same UTC calendar date
- **THEN** they are collapsed into one purchase event so a `0`-day delta does not distort the cadence median

#### Scenario: Insufficient observations fall back cleanly without guessing
- **WHEN** fewer than `min_observations` (default `2`) distinct purchase-date events exist and no `cadence_override` or `expected_cadence_days` is configured
- **THEN** `detect_replenishment_cadence` returns `classification="insufficient_data"`, `observed_median_days=None`, `next_expected_at=None`, `is_due_soon=False`, and `is_overdue=False`
