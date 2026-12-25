"""Strict Pydantic domain contracts for deterministic unit-price normalization."""

from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Annotated

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field


class Unit(StrEnum):
    """Supported measurement units matching the Phase 1A PostgreSQL schema."""

    KG = "kg"
    G = "g"
    L = "l"
    ML = "ml"
    UNIT = "unit"
    PACK = "pack"


class UnitDimension(StrEnum):
    """Physical or counting dimension of a unit."""

    MASS = "mass"
    VOLUME = "volume"
    COUNT = "count"


UNIT_DIMENSIONS: dict[Unit, UnitDimension] = {
    Unit.KG: UnitDimension.MASS,
    Unit.G: UnitDimension.MASS,
    Unit.L: UnitDimension.VOLUME,
    Unit.ML: UnitDimension.VOLUME,
    Unit.UNIT: UnitDimension.COUNT,
    Unit.PACK: UnitDimension.COUNT,
}


def _reject_float_and_parse_decimal(value: object) -> Decimal:
    """Parse Decimal from int, str, or Decimal while rejecting float and bool inputs."""
    if isinstance(value, bool | float):
        raise ValueError("float and bool values are not permitted for exact monetary/quantity math")
    if isinstance(value, Decimal):
        parsed = value
    elif isinstance(value, int | str):
        try:
            parsed = Decimal(value)
        except InvalidOperation as exc:
            raise ValueError(f"invalid decimal value: {value!r}") from exc
    else:
        raise ValueError(f"unsupported type for Decimal: {type(value).__name__}")

    if not parsed.is_finite():
        raise ValueError("decimal value must be finite")
    return parsed


def _ensure_positive_decimal(value: Decimal) -> Decimal:
    """Ensure a parsed Decimal is strictly greater than zero."""
    if value <= 0:
        raise ValueError("value must be greater than zero")
    return value


def _reject_non_int_pack_size(value: object) -> int | None:
    """Reject bool or float for pack_size so integer counts remain exact."""
    if value is None:
        return None
    if isinstance(value, bool | float) or not isinstance(value, int):
        raise ValueError("pack_size must be an exact integer")
    if value < 1:
        raise ValueError("pack_size must be at least 1")
    return value


StrictPositiveDecimal = Annotated[
    Decimal,
    BeforeValidator(_reject_float_and_parse_decimal),
    AfterValidator(_ensure_positive_decimal),
]
StrictPackSize = Annotated[int | None, BeforeValidator(_reject_non_int_pack_size)]
CurrencyCode = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]


class PriceInput(BaseModel):
    """Validated input observation for deterministic unit-price normalization."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    total_price: StrictPositiveDecimal
    quantity: StrictPositiveDecimal
    unit: Unit
    currency: CurrencyCode
    pack_size: StrictPackSize = None


class NormalizedPrice(BaseModel):
    """Normalized unit price output with exact Decimal precision."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    unit_price: Decimal
    canonical_unit: Unit
    canonical_quantity: Decimal
    currency: CurrencyCode
    dimension: UnitDimension
