## ADDED Requirements

### Requirement: Deterministic Content Hashing and Idempotent Observation Persistence
The ingestion pipeline SHALL compute a deterministic SHA-256 `content_hash` for each extracted line item from canonicalized receipt/line attributes (`merchant`, `channel`, `observed_at`, `currency`, `total_price`, `quantity`, `unit`, `raw_item_name`, `line_index`). `price_observations` SHALL enforce uniqueness on non-null `content_hash` values, and `save_observations` SHALL skip conflicting rows (`ON CONFLICT DO NOTHING`) without raising an error.

#### Scenario: Re-ingesting the same receipt produces zero duplicate rows
- **WHEN** the same `ExtractedReceipt` (or identical raw receipt payload) is ingested twice
- **THEN** the first run inserts the observations and reports `skipped_duplicates=0`, and the second run inserts `0` new rows and reports `skipped_duplicates` equal to the number of duplicate line items

### Requirement: Idempotent Vector Document Indexing
Each newly persisted observation SHALL be assigned a deterministic `Document.id` (`uuid5` derived from `content_hash`) and written to `PgvectorDocumentStore` with `DuplicatePolicy.SKIP`. Duplicate observations skipped at the relational persistence step MUST NOT trigger redundant embedding calls.

#### Scenario: Duplicate observations do not create duplicate vector documents
- **WHEN** an observation with an already-persisted `content_hash` is encountered during ingestion
- **THEN** the pipeline skips embedding and vector indexing for that observation and reports it under `skipped_duplicates`
