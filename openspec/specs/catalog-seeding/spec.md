# catalog-seeding Specification

## Purpose

Imports and indexes a bounded basic-basket sample of declared SIPC prices while retaining source identity, dates, and quality metadata for auditable retrieval.

## Requirements

### Requirement: Validated Canonical Scope: Pantry and Beverages
The source-backed seed SHALL include only these validated product families: sunflower oil, carbonated water, white rice, white sugar, packaged coffee, beer, water crackers, wheat flour 0000, Coca-Cola, salt, and yerba mate.

#### Scenario: Excluding an unvalidated pantry product
- **WHEN** a source article belongs to a product family outside the approved pantry and beverage scope
- **THEN** the seeder excludes it from relational observations and RAG documents

### Requirement: Validated Canonical Scope: Household and Personal Care
The source-backed seed SHALL include only these validated product families: cotton, dishwashing detergent, chlorine bleach, laundry powder, toilet paper, and shampoo.

#### Scenario: Excluding an unvalidated household product
- **WHEN** a source article belongs to a product family outside the approved household and personal-care scope
- **THEN** the seeder excludes it from relational observations and RAG documents

### Requirement: Validated Canonical Scope: Produce and Chilled Foods
The source-backed seed SHALL include only these validated product families: bananas, eggs, lettuce, Leonesa cold cut, butter, apples, sliced bread, frankfurters, potatoes, grated cheese, fresh tomatoes, yogurt, and beef burgers.

#### Scenario: Excluding an unvalidated fresh or chilled product
- **WHEN** a source article belongs to a product family outside the approved produce and chilled-food scope
- **THEN** the seeder excludes it from relational observations and RAG documents

### Requirement: Bounded Import of Source-Reported Prices
The seeder SHALL target 50 distinct SIPC article/SKU IDs mapped explicitly to the approved canonical scope. It MUST preserve existing canonical identities and exclude unresolved product variants rather than guessing.

#### Scenario: Importing 50 mapped source articles
- **WHEN** 50 source article IDs have explicit canonical mappings and source-reported store prices within the selected period
- **THEN** the seeder imports at most one actual store declaration per article and target chain, while observation and merchant counts reflect available source coverage rather than the article count

### Requirement: Deterministic Representative Store Sampling
The seeder SHALL select at most one real establishment per mapped article and target merchant chain. It MUST prioritize fresh, non-suspect rows, then the newest source date, then the lowest numeric establishment ID. It SHALL import only actual events for selected establishments within the cutoff and report missing coverage.

#### Scenario: Selecting one branch without inventing coverage
- **WHEN** multiple establishments report a mapped article for a target chain
- **THEN** the seeder applies the deterministic ranking, imports that establishment's actual events only, and leaves unavailable article-chain pairs empty

### Requirement: Source-Reported Prices Only
The seeder SHALL use only actual store prices, per-store price-change events, and dates returned by the Cambio Uruguay Precios API with CKAN product/establishment references. It MUST NOT fabricate prices or fill missing store dates.

#### Scenario: Importing sparse store events
- **WHEN** a mapped article has per-store prices or change events for only some dates in the selected period
- **THEN** the seeder imports only reported evidence and leaves unavailable dates empty

### Requirement: Removing Synthetic Baseline Observations
The implementation MUST remove exactly the 12 synthetic baseline observations from the initializer and initialized database while preserving the 40 canonical items and unrelated source-backed observations.

#### Scenario: Cleaning the placeholder baseline
- **WHEN** the phase seed is applied to a database containing the original 12 placeholder observations
- **THEN** only those identified placeholder rows are removed and no placeholder price is reinserted

### Requirement: Distinguishing Store Evidence from National Aggregates
The seeder SHALL preserve store declarations and per-store change events separately from daily national aggregates, never representing an aggregate as a merchant's price or inferring a daily store price from a gap.

#### Scenario: Indexing an aggregate price series
- **WHEN** the source returns daily national minimum, median, or maximum values without store attribution
- **THEN** those values remain explicitly labeled aggregate RAG evidence and are not inserted as store-level `price_observations`

### Requirement: Source Provenance and Quality
Every imported observation and indexed document SHALL retain source identity, product/store identifiers where available, source date, and freshness or quality status. Stale or suspect rows MUST NOT be presented as current cheapest offers.

#### Scenario: Preserving a stale source row
- **WHEN** a source row is marked stale or suspect
- **THEN** its status remains visible in stored evidence and it is excluded from current-offer claims

### Requirement: Idempotent Source Ingestion
The seeder SHALL derive a stable identity from each source record and use it for relational deduplication and matching document identity; repeated ingestion MUST create no duplicates or restore removed placeholder rows.

#### Scenario: Re-ingesting an unchanged source snapshot
- **WHEN** the same source data is imported repeatedly
- **THEN** existing source-backed observations remain unchanged, placeholder observations stay absent, and source rows and documents are not duplicated

### Requirement: Bounded Acquisition Without Synthetic Fallback
Acquisition SHALL use bounded requests and fail visibly on source, mapping, or validation errors; it MUST NOT call generative extraction or substitute synthetic market prices.

#### Scenario: A source request or product mapping fails
- **WHEN** a bounded request fails or no unambiguous canonical product mapping exists
- **THEN** the run reports the failure or excluded mapping and does not persist a guessed price or item association
