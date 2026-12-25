# deterministic-pricing Specification

## Purpose

Provides strict Pydantic v2 domain contracts and exact Decimal unit-price normalization and comparison functions for household grocery and pharmacy items without relying on floating-point arithmetic or LLMs.

## Requirements

### Requirement: Strict Domain Contracts for Pricing Inputs
The system SHALL define `Unit` (`kg`, `g`, `l`, `ml`, `unit`, `pack`), `UnitDimension` (`mass`, `volume`, `count`), and an immutable `PriceInput` Pydantic v2 model (`extra="forbid"`, `frozen=True`) requiring finite `Decimal > 0` for `total_price` and `quantity` (rejecting `float` and `bool`), an ISO 4217 currency (`^[A-Z]{3}$`), and an optional integer `pack_size >= 1`.

#### Scenario: Rejecting float or non-positive inputs
- **WHEN** a caller constructs `PriceInput` with a Python `float` for `total_price` or `quantity`, or a value `<= 0`, or `NaN`/`Infinity`, or an invalid currency such as `"usd"` or `"US"`
- **THEN** Pydantic raises `ValidationError` before any arithmetic is performed

#### Scenario: Accepting valid Decimal, int, or numeric string inputs
- **WHEN** a caller constructs `PriceInput` with `total_price="2500"`, `quantity=Decimal("500")`, `unit="g"`, `currency="CLP"`
- **THEN** `PriceInput` validates successfully with exact `Decimal` fields

### Requirement: Strict Domain Contract for Normalized Output
The system SHALL define an immutable `NormalizedPrice` Pydantic v2 model (`extra="forbid"`, `frozen=True`) containing `unit_price: Decimal` (quantized to `0.0001` via `ROUND_HALF_UP`), `canonical_unit: Unit`, `canonical_quantity: Decimal`, `currency` (`^[A-Z]{3}$`), and `dimension: UnitDimension`.

#### Scenario: Rejecting unexpected fields on NormalizedPrice
- **WHEN** a caller attempts to construct `NormalizedPrice` with an undeclared field
- **THEN** Pydantic raises `ValidationError`

### Requirement: Deterministic Unit-Price Normalization
The system SHALL expose `normalize_unit_price(item: PriceInput, target_unit: Unit | None = None) -> NormalizedPrice` using exact `Decimal` arithmetic (`ROUND_HALF_UP` to 4 decimal places) with default target units `kg` (mass), `l` (volume), `unit` (count when `unit == "unit"` or `pack_size` is provided), and `pack` (count when `unit == "pack"` and `pack_size is None`).

#### Scenario: Normalizing mass and volume to canonical units
- **WHEN** `normalize_unit_price` is called with `500 g` at `2500 CLP` (no `target_unit`)
- **THEN** it returns `NormalizedPrice(unit_price=Decimal("5000.0000"), canonical_unit=Unit.KG, canonical_quantity=Decimal("0.5000"), currency="CLP", dimension=UnitDimension.MASS)`
- **WHEN** `normalize_unit_price` is called with `750 ml` at `3.00 USD` (no `target_unit`)
- **THEN** it returns `NormalizedPrice(unit_price=Decimal("4.0000"), canonical_unit=Unit.L, canonical_quantity=Decimal("0.7500"), currency="USD", dimension=UnitDimension.VOLUME)`

#### Scenario: Normalizing pack items with and without pack_size
- **WHEN** `normalize_unit_price` is called with `2 pack` (`pack_size=6`) at `12.00 USD`
- **THEN** it returns `NormalizedPrice(unit_price=Decimal("1.0000"), canonical_unit=Unit.UNIT, canonical_quantity=Decimal("12.0000"), currency="USD", dimension=UnitDimension.COUNT)`
- **WHEN** `normalize_unit_price` is called with `2 pack` (`pack_size=None`) and `target_unit=None`
- **THEN** it returns `NormalizedPrice(unit_price=Decimal("6.0000"), canonical_unit=Unit.PACK, canonical_quantity=Decimal("2.0000"), currency="USD", dimension=UnitDimension.COUNT)`

#### Scenario: Deterministic rounding on repeating decimals
- **WHEN** `normalize_unit_price` computes `10.00 / 3` or `10.00 / 6`
- **THEN** `unit_price` rounds deterministically using `ROUND_HALF_UP` to `Decimal("3.3333")` and `Decimal("1.6667")` respectively

### Requirement: Explicit Domain Errors for Incompatible Units and Currencies
The system SHALL define `PricingError` as the base exception, `IncompatibleUnitError(PricingError)`, and `CurrencyMismatchError(PricingError)`, and expose `compare_unit_prices(a: NormalizedPrice, b: NormalizedPrice) -> int` and `price_delta(a: NormalizedPrice, b: NormalizedPrice) -> Decimal`.

#### Scenario: Rejecting cross-dimension or missing-pack-size conversions
- **WHEN** `normalize_unit_price` is called to convert `kg` to `l`, `g` to `unit`, or `pack` (with `pack_size=None`) to `unit`
- **THEN** it raises `IncompatibleUnitError`

#### Scenario: Guarding unit-price comparisons
- **WHEN** `compare_unit_prices` or `price_delta` is called with two `NormalizedPrice` values having different `currency` codes
- **THEN** it raises `CurrencyMismatchError`
- **WHEN** `compare_unit_prices` or `price_delta` is called with matching currencies but different `canonical_unit`s
- **THEN** it raises `IncompatibleUnitError`
