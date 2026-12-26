# hybrid-retrieval Specification

## Purpose

Provides metadata-filtered hybrid dense and lexical retrieval with temporal validity enforcement and deterministic Reciprocal Rank Fusion (RRF) over indexed market observations.

## Requirements

### Requirement: Strict Retrieval Contracts
The system SHALL define immutable Pydantic v2 models (`extra="forbid"`, `frozen=True`) for hybrid retrieval: `RetrievalFilters`, `EvidenceQuery`, `RetrievedEvidence`, and `HybridRetrievalResult`. `EvidenceQuery` MUST reject blank `query` strings, enforce `1 <= top_k <= 20`, enforce weights in `[0.0, 1.0]` with `dense_weight + lexical_weight > 0`, and `RetrievalFilters` MUST enforce ISO 4217 `currency` and `observed_before >= observed_after`.

#### Scenario: Rejecting invalid query bounds or filter windows
- **WHEN** a caller constructs `EvidenceQuery` with `query="   "`, `top_k=25`, `dense_weight=0.0, lexical_weight=0.0`, or `RetrievalFilters` with `observed_before < observed_after`
- **THEN** Pydantic raises `ValidationError` before any embedding or database query executes

### Requirement: Metadata Filtering and Temporal Validity
The system SHALL translate `RetrievalFilters` into Haystack metadata filters for `category_slug`, `merchant`, `channel`, `source_type`, `currency`, and `observed_at` bounds. When `include_expired` is `False`, documents MUST satisfy `(valid_from IS NULL OR valid_from <= as_of)` and `(valid_to IS NULL OR valid_to >= as_of)` against the reference UTC `as_of` timestamp (defaulting to current UTC time).

#### Scenario: Excluding expired and not-yet-active promos by default
- **WHEN** `as_of` is `2026-12-26T12:00:00Z`, `include_expired=False`, and candidates include a promo with `valid_to=2026-12-20T23:59:59Z`, a future promo with `valid_from=2026-12-30T00:00:00Z`, and a non-expiring receipt with `valid_from=None, valid_to=None`
- **THEN** only the non-expiring (and currently active) observations are returned

#### Scenario: Including historical promos when requested
- **WHEN** `include_expired=True` is passed with the same candidates
- **THEN** expired and future observations matching the remaining metadata filters are eligible for ranking and return

### Requirement: Hybrid Dense and Lexical Retrieval with RRF Fusion
The system SHALL execute dense (`PgvectorEmbeddingRetriever`) and lexical (`PgvectorKeywordRetriever`) retrieval with translated metadata filters and fuse results using weighted Reciprocal Rank Fusion (`k = 60`). Ties MUST break deterministically by `score` descending, `observed_at` descending, and `document_id` ascending, truncated to `top_k` items.

#### Scenario: Overlapping hit outranks single-retriever hits
- **WHEN** document `A` ranks 2nd in dense and 2nd in lexical, while document `B` ranks 1st in dense only and document `C` ranks 1st in lexical only (with default weights `0.6` / `0.4`)
- **THEN** document `A` achieves the highest combined RRF score and ranks first in `HybridRetrievalResult.items`

#### Scenario: Empty match returns structured empty result
- **WHEN** neither dense nor lexical retrieval returns any documents matching the query and filters
- **THEN** `HybridEvidenceRetriever.search` returns `HybridRetrievalResult` with `items=()` and `total_candidates=0`
