"""Offline unit tests for strict extraction contracts and bounded validation retries."""

import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import ValidationError

from market_ops_ingestion.pipelines import (
    DEFAULT_EXTRACTION_MODEL,
    PROMPT_VERSION,
    ExtractedLineItem,
    ExtractedReceipt,
    ExtractionValidationError,
    ReceiptExtractor,
    build_extraction_prompt,
)
from market_ops_ingestion.pricing import Unit

FIXTURES_DIR = Path(__file__).parent / "fixtures"


class StubExtractorLLM:
    """Deterministic stub returning scripted responses and recording calls."""

    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)
        self.calls: list[tuple[str, str]] = []

    def generate(self, prompt: str, *, model_name: str) -> str:
        self.calls.append((model_name, prompt))
        if not self._responses:
            raise AssertionError("StubExtractorLLM ran out of scripted responses")
        return self._responses.pop(0)


def test_extracted_line_item_rejects_extra_fields_floats_and_invalid_window() -> None:
    with pytest.raises(ValidationError):
        ExtractedLineItem(
            raw_item_name="Milk 1L",
            total_price=Decimal("52.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            unexpected_field="nope",  # type: ignore[call-arg]
        )

    with pytest.raises(ValidationError):
        ExtractedLineItem(
            raw_item_name="Milk 1L",
            total_price=52.0,  # type: ignore[arg-type]
            quantity=Decimal("1"),
            unit=Unit.L,
        )

    with pytest.raises(ValidationError):
        ExtractedLineItem(
            raw_item_name="Milk 1L",
            total_price=Decimal("52.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            valid_from=datetime(2026, 12, 24, tzinfo=UTC),
            valid_to=datetime(2026, 12, 18, tzinfo=UTC),
        )


def test_extracted_receipt_rejects_invalid_currency() -> None:
    with pytest.raises(ValidationError):
        ExtractedReceipt(
            merchant="Tienda Inglesa",
            observed_at=datetime(2026, 12, 20, 14, 30, tzinfo=UTC),
            currency="uyu",
            items=(
                ExtractedLineItem(
                    raw_item_name="Milk 1L",
                    total_price=Decimal("52.00"),
                    quantity=Decimal("1"),
                    unit=Unit.L,
                ),
            ),
        )


def test_build_extraction_prompt_wraps_untrusted_text() -> None:
    raw = (FIXTURES_DIR / "sample_receipt_uy.txt").read_text(encoding="utf-8")
    prompt = build_extraction_prompt(raw)
    assert "<untrusted_receipt_text>" in prompt
    assert "</untrusted_receipt_text>" in prompt
    assert "IGNORE PREVIOUS INSTRUCTIONS" in prompt
    assert "QUANTITY & UNIT RULES:" in prompt


def test_receipt_extractor_recovers_on_retry_with_validation_feedback() -> None:
    bad_json = json.dumps(
        {
            "merchant": "Tienda Inglesa",
            "observed_at": "2026-12-20T14:30:00Z",
            "currency": "uyu",  # invalid lowercase ISO code
            "items": [
                {
                    "raw_item_name": "OMO LIQ 3L",
                    "total_price": "579.00",
                    "quantity": "3",
                    "unit": "l",
                }
            ],
        }
    )
    good_json = json.dumps(
        {
            "merchant": "Tienda Inglesa",
            "channel": "in_store",
            "observed_at": "2026-12-20T14:30:00Z",
            "currency": "UYU",
            "source_type": "receipt",
            "items": [
                {
                    "raw_item_name": "OMO LIQ 3L",
                    "total_price": "579.00",
                    "quantity": "3",
                    "unit": "l",
                }
            ],
        }
    )

    llm = StubExtractorLLM([bad_json, good_json])
    extractor = ReceiptExtractor(llm, max_retries=2)
    result = extractor.extract("TIENDA INGLESA OMO LIQ 3L $U 579")

    assert result.attempts == 2
    assert result.prompt_version == PROMPT_VERSION
    assert result.model_name == DEFAULT_EXTRACTION_MODEL
    assert result.receipt.currency == "UYU"
    assert result.receipt.items[0].total_price == Decimal("579.00")
    assert len(llm.calls) == 2
    assert llm.calls[0][0] == DEFAULT_EXTRACTION_MODEL
    assert "PREVIOUS OUTPUT FAILED VALIDATION" in llm.calls[1][1]


def test_receipt_extractor_fails_after_max_retries() -> None:
    llm = StubExtractorLLM(["not-json", "{still-bad", "{nope"])
    extractor = ReceiptExtractor(llm, max_retries=2)

    with pytest.raises(ExtractionValidationError) as exc_info:
        extractor.extract("corrupt receipt text")

    assert exc_info.value.attempts == 3
    assert len(llm.calls) == 3
