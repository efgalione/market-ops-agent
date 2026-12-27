## ADDED Requirements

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
