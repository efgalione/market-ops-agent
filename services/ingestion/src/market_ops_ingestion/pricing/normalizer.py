"""Deterministic Decimal unit-price normalizer and comparison helpers."""

from decimal import ROUND_HALF_UP, Decimal

from market_ops_ingestion.pricing.exceptions import (
    CurrencyMismatchError,
    IncompatibleUnitError,
)
from market_ops_ingestion.pricing.models import (
    UNIT_DIMENSIONS,
    NormalizedPrice,
    PriceInput,
    Unit,
    UnitDimension,
)

PRICE_QUANTUM = Decimal("0.0001")

_METRIC_FACTORS_TO_BASE: dict[Unit, Decimal] = {
    Unit.KG: Decimal("1"),
    Unit.G: Decimal("0.001"),
    Unit.L: Decimal("1"),
    Unit.ML: Decimal("0.001"),
}

_DEFAULT_TARGET_UNIT: dict[UnitDimension, Unit] = {
    UnitDimension.MASS: Unit.KG,
    UnitDimension.VOLUME: Unit.L,
    UnitDimension.COUNT: Unit.UNIT,
}


def _resolve_target_unit(item: PriceInput, target_unit: Unit | None) -> Unit:
    """Resolve the target unit, keeping pack items as pack when pack_size is unknown."""
    if target_unit is not None:
        return target_unit
    if item.unit == Unit.PACK and item.pack_size is None:
        return Unit.PACK
    return _DEFAULT_TARGET_UNIT[UNIT_DIMENSIONS[item.unit]]


def _convert_quantity(item: PriceInput, target_unit: Unit) -> Decimal:
    """Convert item.quantity into target_unit using exact Decimal arithmetic."""
    source_dim = UNIT_DIMENSIONS[item.unit]
    target_dim = UNIT_DIMENSIONS[target_unit]
    if source_dim != target_dim:
        raise IncompatibleUnitError(
            f"cannot convert {item.unit.value} ({source_dim.value}) "
            f"to {target_unit.value} ({target_dim.value})"
        )

    if source_dim in (UnitDimension.MASS, UnitDimension.VOLUME):
        base_quantity = item.quantity * _METRIC_FACTORS_TO_BASE[item.unit]
        return base_quantity / _METRIC_FACTORS_TO_BASE[target_unit]

    if item.unit == target_unit:
        return item.quantity

    if item.pack_size is None:
        raise IncompatibleUnitError(
            f"cannot convert between {item.unit.value} and {target_unit.value} without pack_size"
        )

    pack_factor = Decimal(item.pack_size)
    if item.unit == Unit.PACK and target_unit == Unit.UNIT:
        return item.quantity * pack_factor
    return item.quantity / pack_factor


def normalize_unit_price(
    item: PriceInput,
    target_unit: Unit | None = None,
) -> NormalizedPrice:
    """Normalize an observation's total price to a canonical unit price using exact Decimal math."""
    resolved_target = _resolve_target_unit(item, target_unit)
    canonical_quantity = _convert_quantity(item, resolved_target)
    unit_price = (item.total_price / canonical_quantity).quantize(
        PRICE_QUANTUM,
        rounding=ROUND_HALF_UP,
    )
    return NormalizedPrice(
        unit_price=unit_price,
        canonical_unit=resolved_target,
        canonical_quantity=canonical_quantity.quantize(PRICE_QUANTUM, rounding=ROUND_HALF_UP),
        currency=item.currency,
        dimension=UNIT_DIMENSIONS[resolved_target],
    )


def price_delta(a: NormalizedPrice, b: NormalizedPrice) -> Decimal:
    """Return (a.unit_price - b.unit_price) after enforcing currency and unit parity."""
    if a.currency != b.currency:
        raise CurrencyMismatchError(
            f"cannot compare prices in different currencies: {a.currency} vs {b.currency}"
        )
    if a.canonical_unit != b.canonical_unit:
        raise IncompatibleUnitError(
            f"cannot compare prices with different canonical units: "
            f"{a.canonical_unit.value} vs {b.canonical_unit.value}"
        )
    return a.unit_price - b.unit_price


def compare_unit_prices(a: NormalizedPrice, b: NormalizedPrice) -> int:
    """Compare two normalized prices, returning -1, 0, or 1."""
    delta = price_delta(a, b)
    if delta < 0:
        return -1
    if delta > 0:
        return 1
    return 0
