# Spec Delta

## ADDED Requirements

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
