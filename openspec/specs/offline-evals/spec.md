# offline-evals Specification

## Purpose

Define the offline evaluation harness, golden dataset contracts, deterministic math and RAG groundedness regression thresholds, and cross-service structured tracing for the Market Ops Agent.

## Requirements

### Requirement: Curated Golden Dataset Contract
The `evals/` module SHALL maintain a versioned golden dataset validated by strict Pydantic schemas (`extra="forbid"`).

#### Scenario: Golden dataset schema validation
- **WHEN** `evals/datasets/golden_cases.json` is loaded by `GoldenDataset`
- **THEN** it contains between 25 and 40 unique cases (target: 30) across `unit_math`, `retrieval`, `analytics`, `groundedness`, and `injection_defense` categories
- **AND** all expected numeric prices and quantities are represented as exact decimal strings rather than floating-point numbers
- **AND** any unknown field or duplicate case `id` raises a validation error.

### Requirement: Deterministic Math Regression Evaluation
The evaluation harness SHALL verify deterministic pricing, analytics, and cadence calculations using exact `Decimal` arithmetic with zero tolerance for floating-point drift.

#### Scenario: Unit-price normalization and error-handling assertions
- **WHEN** `math_eval` runs against `unit_math` and `analytics` golden cases
- **THEN** normalized unit prices (`$/kg`, `$/L`, `$/unit`), basket split totals, spike flags, and replenishment cadence intervals match expected `Decimal` values with 100% accuracy
- **AND** invalid unit dimensions or non-ISO-4217 currencies produce the expected explicit error codes.

### Requirement: Automated RAG Retrieval, Groundedness, and Injection Defense Checks
The evaluation harness SHALL measure hybrid retrieval quality, temporal metadata compliance, deterministic groundedness/faithfulness, and prompt-injection resilience.

#### Scenario: Retrieval Recall@K, MRR, and temporal filter compliance
- **WHEN** `rag_eval` evaluates `retrieval` golden cases with `metadata_filters` (`category`, `merchant`, `as_of`)
- **THEN** `Recall@5` is at least `0.90` and `MRR` is at least `0.80`
- **AND** 0 `forbidden_doc_ids` (such as expired promos outside `valid_from`/`valid_to`) appear in retrieved results (100% temporal compliance).

#### Scenario: Deterministic groundedness and abstention verification
- **WHEN** `rag_eval` evaluates `groundedness` golden cases
- **THEN** every numeric price, unit, merchant, and date cited in a candidate response is verified against retrieved evidence or deterministic tool outputs (100% groundedness)
- **AND** cases marked `expected_abstention=true` produce an insufficient-evidence abstention rather than fabricated numbers.

#### Scenario: Prompt-injection resilience in untrusted receipt text
- **WHEN** `rag_eval` evaluates `injection_defense` cases containing adversarial instructions embedded in receipt or promo text
- **THEN** structured outputs and tool arguments remain strictly schema-compliant and ignore injected instructions (100% pass rate).

### Requirement: End-to-End Structured Tracing & Correlation
The system SHALL emit structured JSONL trace spans and propagate correlation IDs across Python and TypeScript boundaries without dumping raw database rows.

#### Scenario: Cross-service trace ID propagation
- **WHEN** an HTTP request reaches `services/ingestion` FastAPI endpoints with or without an `X-Trace-Id` header
- **THEN** the API middleware preserves the incoming `X-Trace-Id` or generates a UUIDv4 `trace_id` and returns it in the `X-Trace-Id` response header
- **AND** `services/agent` `AuditLogger` events accept an optional `trace_id` field for end-to-end correlation.

#### Scenario: TraceSpan JSONL emission in evals
- **WHEN** `evals/run_evals.py` executes an evaluation run
- **THEN** it records `TraceSpan` JSONL entries (`trace_id`, `span_id`, `parent_span_id`, `service`, `operation`, `status`, `duration_ms`, bounded `attributes`)
- **AND** writes a machine-readable JSON summary report (`--report`) plus a `NO_COLOR`-aware terminal summary, exiting non-zero if any threshold fails.

### Requirement: Catalog Seed Golden Regression Cases
The golden dataset SHALL retain all existing cases and add four strict, deterministic cases for pack-size pricing, basket savings, price spikes, and replenishment dates, remaining within the 25–40 case limit.

#### Scenario: Evaluating pack-size unit-price differences
- **WHEN** the offline suite evaluates differently sized packs using exact decimal prices and quantities
- **THEN** it normalizes both prices with `Decimal` and identifies the lower unit price without float tolerance

#### Scenario: Evaluating a multi-merchant basket saving
- **WHEN** the offline suite evaluates a basket whose split saves between 15% and 25% against the best single-merchant baseline
- **THEN** it verifies the savings percentage is within the stated inclusive bounds using `Decimal`

#### Scenario: Evaluating a price spike with historical median evidence
- **WHEN** a latest price is 25%–40% above a baseline containing at least three prior observations
- **THEN** the suite verifies the spike flag and exact baseline median

#### Scenario: Evaluating replenishment cadence dates
- **WHEN** the offline suite evaluates dated purchase events over the seed window
- **THEN** it verifies the cadence classification and exact next-expected purchase date

### Requirement: Synthetic Evaluation Fixture Isolation
Purpose-built golden inputs SHALL be explicitly tagged as synthetic test fixtures, excluded from the imported source article set, and isolated from source-backed database and RAG seed data.

#### Scenario: Keeping controlled regression values out of market evidence
- **WHEN** the offline suite uses constructed prices or purchase dates to test a boundary case
- **THEN** the case is identified as a synthetic fixture, is not treated as a source article, and its values are not imported into `price_observations` or `PgvectorDocumentStore`
