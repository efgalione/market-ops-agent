"""Strict Pydantic v2 contracts for Phase 3A deterministic analytics."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

from market_ops_ingestion.pricing.models import (
    CurrencyCode,
    StrictPositiveDecimal,
    Unit,
    _reject_float_and_parse_decimal,
)

StrictThresholdDecimal = Annotated[
    Decimal,
    BeforeValidator(_reject_float_and_parse_decimal),
    Field(gt=Decimal("0"), le=Decimal("10")),
]


def _validate_item_ref(
    canonical_item_id: UUID | None,
    canonical_name: str | None,
) -> str | None:
    """Ensure at least one item identifier is provided and normalize canonical_name."""
    trimmed = canonical_name.strip() if canonical_name is not None else None
    if canonical_item_id is None and (trimmed is None or not trimmed):
        raise ValueError("either canonical_item_id or a non-empty canonical_name is required")
    return trimmed if trimmed else None


class CanonicalItemRecord(BaseModel):
    """Canonical catalog item record returned by an analytics repository."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    canonical_name: str
    category_slug: str
    default_unit: Unit
    expected_cadence_days: int | None = None


class ObservationRecord(BaseModel):
    """Raw price observation record returned by an analytics repository."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    canonical_item_id: UUID
    merchant: str
    channel: str
    observed_at: datetime
    currency: CurrencyCode
    total_price: StrictPositiveDecimal
    quantity: StrictPositiveDecimal
    unit: Unit
    source_type: str
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    source_provider: str | None = None
    freshness: str | None = None
    source_verdict: str | None = None


class PriceHistoryQuery(BaseModel):
    """Validated query for deterministic price history aggregation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID | None = None
    canonical_name: str | None = None
    merchant: str | None = None
    currency: CurrencyCode | None = None
    lookback_days: int = Field(default=180, ge=1, le=3650)
    limit: int = Field(default=50, ge=1, le=200)
    as_of: datetime | None = None

    @model_validator(mode="after")
    def _check_item_reference(self) -> "PriceHistoryQuery":
        trimmed = _validate_item_ref(self.canonical_item_id, self.canonical_name)
        object.__setattr__(self, "canonical_name", trimmed)
        if self.merchant is not None:
            m = self.merchant.strip()
            object.__setattr__(self, "merchant", m if m else None)
        return self


class PriceHistoryPoint(BaseModel):
    """Single normalized price observation in chronological history."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    observation_id: UUID
    merchant: str
    channel: str
    observed_at: datetime
    currency: CurrencyCode
    unit_price: Decimal
    canonical_unit: Unit
    total_price: Decimal
    quantity: Decimal
    unit: Unit
    source_type: str


class PriceHistoryResult(BaseModel):
    """Aggregated deterministic price history and summary statistics."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID
    canonical_name: str
    canonical_unit: Unit
    currency: CurrencyCode | None
    observation_count: int
    min_unit_price: Decimal | None
    max_unit_price: Decimal | None
    median_unit_price: Decimal | None
    latest_unit_price: Decimal | None
    points: tuple[PriceHistoryPoint, ...]


class BasketItemRequest(BaseModel):
    """Single requested item in a shopping basket."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID | None = None
    canonical_name: str | None = None
    quantity: StrictPositiveDecimal
    unit: Unit

    @model_validator(mode="after")
    def _check_item_reference(self) -> "BasketItemRequest":
        trimmed = _validate_item_ref(self.canonical_item_id, self.canonical_name)
        object.__setattr__(self, "canonical_name", trimmed)
        return self


class BasketSplitRequest(BaseModel):
    """Validated request for deterministic multi-merchant basket optimization."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    items: tuple[BasketItemRequest, ...] = Field(min_length=1, max_length=50)
    currency: CurrencyCode = "UYU"
    max_merchants: int = Field(default=3, ge=1, le=5)
    lookback_days: int = Field(default=90, ge=1, le=3650)
    as_of: datetime | None = None


class BasketItemAllocation(BaseModel):
    """Optimal merchant assignment for a covered basket item."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID
    canonical_name: str
    merchant: str
    requested_quantity: Decimal
    requested_unit: Unit
    unit_price: Decimal
    estimated_cost: Decimal
    observed_at: datetime


class UncoveredBasketItem(BaseModel):
    """Basket item that could not be priced from valid observations."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID | None = None
    canonical_name: str | None = None
    requested_quantity: Decimal
    requested_unit: Unit
    reason: str


class SingleMerchantBaseline(BaseModel):
    """Cheapest single merchant covering all covered basket items."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    merchant: str
    total_cost: Decimal


class BasketSplitResult(BaseModel):
    """Deterministic multi-merchant basket split and savings summary."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    currency: CurrencyCode
    allocations: tuple[BasketItemAllocation, ...]
    uncovered_items: tuple[UncoveredBasketItem, ...]
    merchants_used: tuple[str, ...]
    total_cost: Decimal
    single_merchant_baseline: SingleMerchantBaseline | None
    estimated_savings: Decimal


class PriceSpikeQuery(BaseModel):
    """Validated query for rolling-window price anomaly detection."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID | None = None
    canonical_name: str | None = None
    merchant: str | None = None
    currency: CurrencyCode | None = None
    lookback_days: int = Field(default=90, ge=1, le=3650)
    spike_threshold_pct: StrictThresholdDecimal = Decimal("0.20")
    min_baseline_points: int = Field(default=3, ge=1, le=100)
    as_of: datetime | None = None

    @model_validator(mode="after")
    def _check_item_reference(self) -> "PriceSpikeQuery":
        trimmed = _validate_item_ref(self.canonical_item_id, self.canonical_name)
        object.__setattr__(self, "canonical_name", trimmed)
        if self.merchant is not None:
            m = self.merchant.strip()
            object.__setattr__(self, "merchant", m if m else None)
        return self


class PriceSpikeResult(BaseModel):
    """Deterministic rolling-window price spike evaluation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID
    canonical_name: str
    canonical_unit: Unit
    currency: CurrencyCode | None
    status: Literal["ok", "spike", "insufficient_data"]
    is_spike: bool
    latest_unit_price: Decimal | None
    latest_observed_at: datetime | None
    latest_merchant: str | None
    baseline_median: Decimal | None
    baseline_count: int
    delta_pct: Decimal | None
    threshold_pct: Decimal
    reason: str


CadenceClassification = Literal[
    "weekly",
    "biweekly",
    "monthly",
    "irregular",
    "insufficient_data",
]


class CadenceQuery(BaseModel):
    """Validated query for deterministic replenishment cadence detection."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID | None = None
    canonical_name: str | None = None
    merchant: str | None = None
    lookback_days: int = Field(default=365, ge=7, le=3650)
    min_observations: int = Field(default=2, ge=2, le=20)
    due_soon_window_days: int = Field(default=3, ge=0, le=30)
    cadence_override_days: int | None = Field(default=None, ge=1, le=365)
    as_of: datetime | None = None

    @model_validator(mode="after")
    def _check_item_reference(self) -> "CadenceQuery":
        trimmed = _validate_item_ref(self.canonical_item_id, self.canonical_name)
        object.__setattr__(self, "canonical_name", trimmed)
        if self.merchant is not None:
            m = self.merchant.strip()
            object.__setattr__(self, "merchant", m if m else None)
        return self


class CadenceResult(BaseModel):
    """Deterministic replenishment cadence analysis for a canonical item."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    canonical_item_id: UUID
    canonical_name: str
    classification: CadenceClassification
    purchase_event_count: int
    observed_median_days: Decimal | None
    effective_cadence_days: int | None
    last_observed_at: datetime | None
    next_expected_at: datetime | None
    days_until_due: int | None
    is_due_soon: bool
    is_overdue: bool
    reason: str
