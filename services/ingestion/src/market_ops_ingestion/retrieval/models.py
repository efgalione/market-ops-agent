"""Strict Pydantic v2 contracts for Phase 2B metadata-filtered hybrid retrieval."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from market_ops_ingestion.pipelines.models import Channel, NonEmptyStr, SourceType
from market_ops_ingestion.pricing.models import Unit


class RetrievalFilters(BaseModel):
    """Metadata and temporal validity filters for hybrid evidence queries."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    category_slugs: tuple[NonEmptyStr, ...] = ()
    merchants: tuple[NonEmptyStr, ...] = ()
    channels: tuple[Channel, ...] = ()
    source_types: tuple[SourceType, ...] = ()
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    as_of: datetime | None = None
    include_expired: bool = False
    observed_after: datetime | None = None
    observed_before: datetime | None = None

    @model_validator(mode="after")
    def _validate_observed_range(self) -> "RetrievalFilters":
        if self.observed_after is not None and self.observed_before is not None:
            if self.observed_before < self.observed_after:
                raise ValueError("observed_before must be greater than or equal to observed_after")
        return self


class EvidenceQuery(BaseModel):
    """Bounded hybrid search query with RRF fusion weights."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    query: NonEmptyStr
    filters: RetrievalFilters = RetrievalFilters()
    top_k: int = Field(default=5, ge=1, le=20)
    dense_weight: float = Field(default=0.6, ge=0.0, le=1.0)
    lexical_weight: float = Field(default=0.4, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _validate_weights(self) -> "EvidenceQuery":
        if self.dense_weight + self.lexical_weight <= 0.0:
            raise ValueError("dense_weight + lexical_weight must be greater than 0")
        return self


class RetrievedEvidence(BaseModel):
    """Single retrieved price observation with RRF score and rank provenance."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    document_id: NonEmptyStr
    canonical_item_id: UUID
    canonical_name: NonEmptyStr
    category_slug: NonEmptyStr
    merchant: NonEmptyStr
    channel: Channel
    source_type: SourceType
    observed_at: datetime
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    normalized_unit_price: Decimal
    normalized_unit: Unit
    content: NonEmptyStr
    score: float = Field(ge=0.0)
    dense_rank: int | None = Field(default=None, ge=1)
    lexical_rank: int | None = Field(default=None, ge=1)


class HybridRetrievalResult(BaseModel):
    """Structured output of a hybrid dense + lexical retrieval query."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    query: NonEmptyStr
    as_of: datetime
    total_candidates: int = Field(ge=0)
    items: tuple[RetrievedEvidence, ...] = ()
