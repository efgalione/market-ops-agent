"""Pure unit tests for deterministic unit-price normalization and validation."""

from decimal import Decimal

import pytest
from pydantic import ValidationError

from market_ops_ingestion.pricing import (
    CurrencyMismatchError,
    IncompatibleUnitError,
    NormalizedPrice,
    PriceInput,
    Unit,
    UnitDimension,
    compare_unit_prices,
    normalize_unit_price,
    price_delta,
)


def test_normalize_grams_to_kilograms() -> None:
    item = PriceInput(
        total_price=Decimal("2500"),
        quantity=Decimal("500"),
        unit=Unit.G,
        currency="CLP",
    )
    result = normalize_unit_price(item)
    assert result == NormalizedPrice(
        unit_price=Decimal("5000.0000"),
        canonical_unit=Unit.KG,
        canonical_quantity=Decimal("0.5000"),
        currency="CLP",
        dimension=UnitDimension.MASS,
    )


def test_normalize_milliliters_to_liters() -> None:
    item = PriceInput(
        total_price="3.00",
        quantity=750,
        unit=Unit.ML,
        currency="USD",
    )
    result = normalize_unit_price(item)
    assert result == NormalizedPrice(
        unit_price=Decimal("4.0000"),
        canonical_unit=Unit.L,
        canonical_quantity=Decimal("0.7500"),
        currency="USD",
        dimension=UnitDimension.VOLUME,
    )


def test_normalize_explicit_target_unit_within_dimension() -> None:
    item = PriceInput(
        total_price=Decimal("10.00"),
        quantity=Decimal("2"),
        unit=Unit.KG,
        currency="USD",
    )
    result = normalize_unit_price(item, target_unit=Unit.G)
    assert result.canonical_unit == Unit.G
    assert result.canonical_quantity == Decimal("2000.0000")
    assert result.unit_price == Decimal("0.0050")


def test_normalize_pack_with_pack_size_to_unit() -> None:
    item = PriceInput(
        total_price=Decimal("12.00"),
        quantity=2,
        unit=Unit.PACK,
        currency="USD",
        pack_size=6,
    )
    result = normalize_unit_price(item)
    assert result == NormalizedPrice(
        unit_price=Decimal("1.0000"),
        canonical_unit=Unit.UNIT,
        canonical_quantity=Decimal("12.0000"),
        currency="USD",
        dimension=UnitDimension.COUNT,
    )


def test_normalize_pack_without_pack_size_defaults_to_pack() -> None:
    item = PriceInput(
        total_price=Decimal("12.00"),
        quantity=2,
        unit=Unit.PACK,
        currency="USD",
    )
    result = normalize_unit_price(item)
    assert result == NormalizedPrice(
        unit_price=Decimal("6.0000"),
        canonical_unit=Unit.PACK,
        canonical_quantity=Decimal("2.0000"),
        currency="USD",
        dimension=UnitDimension.COUNT,
    )


def test_normalize_pack_to_unit_without_pack_size_raises() -> None:
    item = PriceInput(
        total_price=Decimal("12.00"),
        quantity=2,
        unit=Unit.PACK,
        currency="USD",
    )
    with pytest.raises(IncompatibleUnitError):
        normalize_unit_price(item, target_unit=Unit.UNIT)


def test_normalize_unit_to_pack_with_pack_size() -> None:
    item = PriceInput(
        total_price=Decimal("12.00"),
        quantity=12,
        unit=Unit.UNIT,
        currency="USD",
        pack_size=6,
    )
    result = normalize_unit_price(item, target_unit=Unit.PACK)
    assert result.canonical_unit == Unit.PACK
    assert result.canonical_quantity == Decimal("2.0000")
    assert result.unit_price == Decimal("6.0000")


def test_deterministic_rounding_round_half_up() -> None:
    third = normalize_unit_price(
        PriceInput(total_price="10.00", quantity=3, unit=Unit.UNIT, currency="USD")
    )
    sixth = normalize_unit_price(
        PriceInput(total_price="10.00", quantity=6, unit=Unit.UNIT, currency="USD")
    )
    assert third.unit_price == Decimal("3.3333")
    assert sixth.unit_price == Decimal("1.6667")


@pytest.mark.parametrize(
    ("source_unit", "target_unit"),
    [
        (Unit.KG, Unit.L),
        (Unit.G, Unit.UNIT),
        (Unit.ML, Unit.G),
        (Unit.UNIT, Unit.KG),
    ],
)
def test_cross_dimension_conversion_raises(source_unit: Unit, target_unit: Unit) -> None:
    item = PriceInput(total_price=10, quantity=1, unit=source_unit, currency="USD")
    with pytest.raises(IncompatibleUnitError):
        normalize_unit_price(item, target_unit=target_unit)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"total_price": 10.5, "quantity": 1, "unit": Unit.KG, "currency": "USD"},
        {"total_price": 10, "quantity": 0.5, "unit": Unit.KG, "currency": "USD"},
        {"total_price": True, "quantity": 1, "unit": Unit.KG, "currency": "USD"},
        {"total_price": 0, "quantity": 1, "unit": Unit.KG, "currency": "USD"},
        {"total_price": -5, "quantity": 1, "unit": Unit.KG, "currency": "USD"},
        {"total_price": 10, "quantity": 0, "unit": Unit.KG, "currency": "USD"},
        {"total_price": Decimal("NaN"), "quantity": 1, "unit": Unit.KG, "currency": "USD"},
        {"total_price": Decimal("Infinity"), "quantity": 1, "unit": Unit.KG, "currency": "USD"},
        {"total_price": 10, "quantity": 1, "unit": Unit.KG, "currency": "usd"},
        {"total_price": 10, "quantity": 1, "unit": Unit.KG, "currency": "US"},
        {"total_price": 10, "quantity": 1, "unit": Unit.PACK, "currency": "USD", "pack_size": 0},
        {"total_price": 10, "quantity": 1, "unit": Unit.PACK, "currency": "USD", "pack_size": True},
        {"total_price": 10, "quantity": 1, "unit": Unit.KG, "currency": "USD", "extra_field": 1},
    ],
)
def test_price_input_rejects_invalid_values(kwargs: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        PriceInput(**kwargs)  # type: ignore[arg-type]


def test_compare_unit_prices_and_price_delta() -> None:
    cheaper = normalize_unit_price(
        PriceInput(total_price="4.00", quantity=500, unit=Unit.G, currency="USD")
    )
    pricier = normalize_unit_price(
        PriceInput(total_price="9.50", quantity=1, unit=Unit.KG, currency="USD")
    )
    assert compare_unit_prices(cheaper, pricier) == -1
    assert compare_unit_prices(pricier, cheaper) == 1
    assert compare_unit_prices(cheaper, cheaper) == 0
    assert price_delta(pricier, cheaper) == Decimal("1.5000")


def test_compare_unit_prices_guards_currency_and_unit() -> None:
    usd_kg = normalize_unit_price(
        PriceInput(total_price="5.00", quantity=1, unit=Unit.KG, currency="USD")
    )
    clp_kg = normalize_unit_price(
        PriceInput(total_price="5000", quantity=1, unit=Unit.KG, currency="CLP")
    )
    usd_l = normalize_unit_price(
        PriceInput(total_price="5.00", quantity=1, unit=Unit.L, currency="USD")
    )
    with pytest.raises(CurrencyMismatchError):
        compare_unit_prices(usd_kg, clp_kg)
    with pytest.raises(IncompatibleUnitError):
        compare_unit_prices(usd_kg, usd_l)
