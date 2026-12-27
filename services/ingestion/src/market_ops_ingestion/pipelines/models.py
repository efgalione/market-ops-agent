"""Strict Pydantic v2 contracts for extraction, entity resolution, and ingestion."""

from datetime import datetime
from enum import StrEnum
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

from market_ops_ingestion.pricing.models import (
    NormalizedPrice,
    StrictPositiveDecimal,
    Unit,
    _reject_non_int_pack_size,
)


class Channel(StrEnum):
    """Supported purchase channels matching the Phase 1A PostgreSQL schema."""

    IN_STORE = "in_store"
    ONLINE = "online"
    APP = "app"
    WHOLESALE = "wholesale"
    FAIR = "fair"


class SourceType(StrEnum):
    """Supported observation source types matching the Phase 1A PostgreSQL schema."""

    RECEIPT = "receipt"
    CATALOG = "catalog"
    PROMO = "promo"
    MANUAL = "manual"


class ResolutionStatus(StrEnum):
    """Outcome of resolving a raw extracted item name against canonical items."""

    MATCHED = "matched"
    UNRESOLVED = "unresolved"


StrictPackSize = Annotated[int | None, BeforeValidator(_reject_non_int_pack_size)]


def _strip_nonempty(value: object) -> str:
    """Validate and trim non-empty strings."""
    if not isinstance(value, str):
        raise ValueError("value must be a string")
    trimmed = value.strip()
    if not trimmed:
        raise ValueError("value must not be empty")
    return trimmed


NonEmptyStr = Annotated[str, BeforeValidator(_strip_nonempty)]


class ExtractedLineItem(BaseModel):
    """Single extracted price line item from an unstructured receipt or promo."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    raw_item_name: NonEmptyStr
    total_price: StrictPositiveDecimal
    quantity: StrictPositiveDecimal
    unit: Unit
    pack_size: StrictPackSize = None
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    notes: str | None = None

    @model_validator(mode="after")
    def _validate_window(self) -> "ExtractedLineItem":
        if self.valid_from is not None and self.valid_to is not None:
            if self.valid_to < self.valid_from:
                raise ValueError("valid_to must be greater than or equal to valid_from")
        return self


class ExtractedReceipt(BaseModel):
    """Strict structured extraction output for a receipt, catalog, or promo snippet."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    merchant: NonEmptyStr
    channel: Channel = Channel.IN_STORE
    observed_at: datetime
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    source_type: SourceType = SourceType.RECEIPT
    items: tuple[ExtractedLineItem, ...] = Field(min_length=1)


class ExtractionResult(BaseModel):
    """Extractor output including model routing and retry telemetry."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    receipt: ExtractedReceipt
    prompt_version: NonEmptyStr
    model_name: NonEmptyStr
    attempts: int = Field(ge=1)


class CanonicalItemRecord(BaseModel):
    """Lightweight representation of a canonical_items row for entity resolution."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    canonical_name: NonEmptyStr
    category_slug: NonEmptyStr
    default_unit: Unit


class ResolutionCandidate(BaseModel):
    """Candidate canonical item with similarity score in [0, 1]."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID
    canonical_name: NonEmptyStr
    category_slug: NonEmptyStr
    similarity: float = Field(ge=0.0, le=1.0)


class ResolutionResult(BaseModel):
    """Result of resolving a raw item name against known canonical items."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    raw_item_name: NonEmptyStr
    status: ResolutionStatus
    canonical_item_id: UUID | None = None
    canonical_name: str | None = None
    category_slug: str | None = None
    match_method: str | None = None
    similarity: float = Field(ge=0.0, le=1.0)
    candidates: tuple[ResolutionCandidate, ...] = ()


class IngestedObservation(BaseModel):
    """Validated observation ready for PostgreSQL persistence and Haystack indexing."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    observation_id: UUID
    canonical_item_id: UUID
    canonical_name: NonEmptyStr
    category_slug: NonEmptyStr
    merchant: NonEmptyStr
    channel: Channel
    observed_at: datetime
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    total_price: StrictPositiveDecimal
    quantity: StrictPositiveDecimal
    unit: Unit
    source_type: SourceType
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    notes: str | None = None
    normalized_price: NormalizedPrice
    prompt_version: NonEmptyStr
    content_hash: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")


class IngestionReport(BaseModel):
    """Summary returned by IngestionPipeline.ingest_text."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    extraction: ExtractionResult
    ingested: tuple[IngestedObservation, ...] = ()
    unresolved_items: tuple[ResolutionResult, ...] = ()
    indexed_document_ids: tuple[str, ...] = ()
    skipped_duplicates: int = Field(default=0, ge=0)
