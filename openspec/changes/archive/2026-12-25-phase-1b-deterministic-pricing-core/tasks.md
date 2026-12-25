# Tasks: Phase 1B — Deterministic Unit-Price Normalizer

- [x] 1.1 Ensure Python 3.11+ and `uv` are available in the environment, and initialize `services/ingestion/pyproject.toml` with `pydantic>=2.0`, `pytest`, and `ruff`.
- [x] 1.2 Implement `exceptions.py` (`PricingError`, `IncompatibleUnitError`, `CurrencyMismatchError`) and `models.py` (`Unit`, `UnitDimension`, `PriceInput`, `NormalizedPrice`) with strict `Decimal` and ISO 4217 validation.
- [x] 1.3 Implement `normalizer.py` (`normalize_unit_price`, `compare_unit_prices`, `price_delta`) using table-driven `Decimal` conversions and `ROUND_HALF_UP` quantization.
- [x] 1.4 Add comprehensive pure unit tests in `services/ingestion/tests/pricing/test_normalizer.py` covering all dimensions, `pack_size` rules, rounding, `float` rejection, and domain errors.
- [x] 1.5 Verify all checks pass: `uv run pytest` and `uv run ruff check .` / `uv run ruff format --check .`.
