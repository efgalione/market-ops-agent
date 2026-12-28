"""Unit tests for evals Pydantic contracts and 30-case golden dataset."""

from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import ValidationError

from market_ops_evals.models import (
    GoldenCase,
    GoldenCategory,
    GoldenDataset,
    _parse_decimal_str,
)
from market_ops_evals.runner import load_golden_dataset

DATASET_PATH = Path(__file__).resolve().parents[1] / "datasets" / "golden_cases.json"


def test_golden_dataset_loads_34_unique_cases() -> None:
    dataset = load_golden_dataset(DATASET_PATH)
    assert dataset.version == "1.0.0"
    assert len(dataset.cases) == 34
    categories = {c.category for c in dataset.cases}
    assert categories == set(GoldenCategory)
    phase8_cases = [case for case in dataset.cases if "phase-8" in case.tags]
    assert len(phase8_cases) == 4
    assert all("synthetic_fixture" in case.tags for case in phase8_cases)


def test_parse_decimal_str_rejects_float_and_bool() -> None:
    assert _parse_decimal_str("4.50") == Decimal("4.50")
    assert _parse_decimal_str(Decimal("2")) == Decimal("2")
    with pytest.raises(ValueError, match="float and bool"):
        _parse_decimal_str(4.5)
    with pytest.raises(ValueError, match="float and bool"):
        _parse_decimal_str(True)
    with pytest.raises(ValueError, match="invalid decimal"):
        _parse_decimal_str("not-a-number")
    with pytest.raises(ValueError, match="finite"):
        _parse_decimal_str("NaN")
    with pytest.raises(ValueError, match="unsupported decimal type"):
        _parse_decimal_str([1])


def test_golden_dataset_rejects_duplicate_ids_and_extra_fields() -> None:
    base_case = GoldenCase(
        id="dup-1",
        category=GoldenCategory.UNIT_MATH,
        description="sample",
        input_payload={"op": "normalize"},
        expected_decimal="1.00",
    )
    assert base_case.expected_decimal_value() == Decimal("1.00")

    with pytest.raises(ValidationError, match="duplicate golden case id"):
        GoldenDataset(version="1.0.0", cases=[base_case] * 25)

    with pytest.raises(ValidationError):
        GoldenCase(
            id="extra-1",
            category=GoldenCategory.UNIT_MATH,
            description="sample",
            input_payload={},
            unknown_field="nope",  # type: ignore[call-arg]
        )


def test_strict_analytics_expectations_reject_float_and_incomplete_bounds() -> None:
    with pytest.raises(ValidationError, match="float and bool"):
        GoldenCase(
            id="float-expectation",
            category=GoldenCategory.ANALYTICS,
            description="reject inexact expected savings",
            input_payload={"op": "basket_split"},
            expected_min_savings_pct=15.0,
            expected_max_savings_pct="25.0",
        )

    with pytest.raises(ValidationError, match="both expected savings"):
        GoldenCase(
            id="incomplete-expectation",
            category=GoldenCategory.ANALYTICS,
            description="require both savings bounds",
            input_payload={"op": "basket_split"},
            expected_min_savings_pct="15.0",
        )

    with pytest.raises(ValidationError, match="float and bool"):
        GoldenCase(
            id="float-decimal",
            category=GoldenCategory.UNIT_MATH,
            description="reject inexact normalized price",
            input_payload={"op": "normalize"},
            expected_decimal=1.25,
        )
