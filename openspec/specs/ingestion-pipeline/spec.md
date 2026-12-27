# ingestion-pipeline Specification

## Purpose

Ingest unstructured grocery and pharmacy receipts, catalogs, and promos using strict schema-validated LLM extraction, canonical entity resolution, deterministic unit-price normalization, and pgvector HNSW indexing via Haystack.

## Requirements

### Requirement: Strict Extraction Contracts
The system SHALL define immutable Pydantic v2 models (`extra="forbid"`, `frozen=True`) for extracted receipt and promo data: `ExtractedLineItem`, `ExtractedReceipt`, `ExtractionResult`, `ResolutionStatus`, `ResolutionResult`, and `IngestedObservation`. Models MUST reject `float`/`bool` numeric inputs, require `Decimal > 0` for price/quantity, enforce ISO 4217 currency (`^[A-Z]{3}$`), and reject `valid_to < valid_from`.

#### Scenario: Rejecting unexpected fields, floats, or invalid windows
- **WHEN** an LLM payload contains an undeclared field, a Python `float` for `total_price` or `quantity`, an invalid currency such as `"usd"`, or `valid_to < valid_from`
- **THEN** Pydantic raises `ValidationError` before any persistence or pricing calculation occurs

### Requirement: Versioned Prompts and Bounded Validation Retries
The system SHALL maintain versioned extraction prompts (`EXTRACTION_PROMPT_V1`, `PROMPT_VERSION = "v1"`) that frame raw receipt/promo text as untrusted data, route extraction to `gemini-2.5-flash` by default via an `ExtractorLLM` protocol, and retry failed JSON/schema validations up to `max_retries` (default `2`, maximum `3` total attempts) by supplying the validation error back to the extractor.

#### Scenario: Recovering from a transient schema error within retry budget
- **WHEN** the first LLM response fails JSON parsing or Pydantic validation and the second response returns valid schema-compliant JSON
- **THEN** `ReceiptExtractor.extract` returns the validated `ExtractedReceipt` tagged with `prompt_version` and `attempts=2`

#### Scenario: Failing explicitly after exhausting validation retries
- **WHEN** all attempts up to `1 + max_retries` fail validation
- **THEN** `ReceiptExtractor.extract` raises `ExtractionValidationError` without persisting partial data

### Requirement: Canonical Entity Resolution and Deduplication
The system SHALL resolve each `raw_item_name` against known `canonical_items` via `CanonicalEntityResolver`, applying deterministic text normalization first for exact matching and falling back to embedding similarity with a configurable `min_similarity` threshold (default `0.80`). Unmatched items MUST be returned as `ResolutionStatus.UNRESOLVED` with candidate suggestions without auto-creating `canonical_items`.

#### Scenario: Exact normalized match resolves deterministically
- **WHEN** `raw_item_name` is `"  Leche  Entera UHT 1L "` and canonical items include `"Leche Entera UHT 1L"`
- **THEN** `CanonicalEntityResolver.resolve` returns `status=ResolutionStatus.MATCHED` with `match_method="exact_normalized"` and `similarity=1.0`

#### Scenario: Low-similarity item is flagged as unresolved
- **WHEN** no canonical item meets `min_similarity`
- **THEN** `CanonicalEntityResolver.resolve` returns `status=ResolutionStatus.UNRESOLVED` with `canonical_item_id=None` and candidate suggestions, and no `canonical_items` row is created

### Requirement: Chunking, Embedding, and PgvectorDocumentStore HNSW Indexing
The system SHALL convert each resolved observation into a Haystack `Document` with normalized text and structured metadata (`canonical_item_id`, `category`, `merchant`, `channel`, `observed_at`, `valid_from`, `valid_to`, `source_type`, `currency`, `unit_price`, `canonical_unit`, `prompt_version`), embed it with `gemini-embedding-001` (default dimension `768`), and store it in `PgvectorDocumentStore` with cosine similarity and HNSW indexing.

#### Scenario: Document metadata and unit math are attached before indexing
- **WHEN** an extracted line item resolves to a canonical item and passes `normalize_unit_price`
- **THEN** the indexed Haystack `Document` includes the exact `Decimal`-derived `unit_price` string, `canonical_unit`, `prompt_version`, and temporal/merchant metadata alongside its embedding vector

### Requirement: Offline-Testable Pipeline and Database Persistence
The system SHALL isolate external LLM, embedding, and PostgreSQL dependencies behind clean protocols/adapters so the full ingestion pipeline—including `ReceiptExtractor`, `CanonicalEntityResolver`, Phase 1B `normalize_unit_price` validation, observation persistence, and document indexing—is deterministically testable offline without network or live database access.

#### Scenario: Full ingestion pipeline runs offline with stub adapters
- **WHEN** `IngestionPipeline.ingest_text` is invoked with stubbed `ExtractorLLM`, `TextEmbedder`, `ObservationRepository`, and `DocumentStore`
- **THEN** matched items are normalized via `normalize_unit_price`, persisted once, and indexed as Haystack `Document`s, while unresolved items are returned in `IngestionReport.unresolved_items` without failing the batch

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
