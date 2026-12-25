# Design: Deterministic Pricing Core (`services/ingestion/`)

## Package Structure
```text
services/ingestion/
├── pyproject.toml
├── uv.lock
├── src/
│   └── market_ops_ingestion/
│       ├── __init__.py
│       └── pricing/
│           ├── __init__.py
│           ├── exceptions.py
│           ├── models.py
│           └── normalizer.py
└── tests/
    └── pricing/
        └── test_normalizer.py
```

## Architectural Decisions
1. **Strict `Decimal` Boundary:**
   - A custom Pydantic `BeforeValidator` (`_reject_float_and_parse_decimal`) explicitly rejects `float` and `bool` values before parsing `Decimal` from `Decimal`, `int`, or `str`, and rejects non-finite values (`NaN`, `Infinity`).
   - All arithmetic uses `decimal.Decimal` with explicit quantization (`Decimal("0.0001")`, `ROUND_HALF_UP`).
2. **Table-Driven Unit Conversion:**
   - Unit dimensions and metric conversion factors to base units (`kg` for mass, `l` for volume) are stored in immutable dictionaries rather than `if/elif` chains.
   - `COUNT` conversions handle `unit` and `pack` uniformly by computing `total_units = quantity * pack_size` when converting `pack` → `unit` and `total_packs = quantity / pack_size` when converting `unit` → `pack` (when `pack_size` is provided).
3. **Pure Functions & Zero Side Effects:**
   - `pricing/` has no database, network, or LLM dependencies, enabling fast sub-second `pytest` execution and clean reuse by both Haystack ingestion pipelines (Phase 2A) and FastAPI analytics endpoints (Phase 3A).
