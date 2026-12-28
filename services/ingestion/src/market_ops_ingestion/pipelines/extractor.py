"""Structured LLM receipt/promo extractor with bounded validation retries."""

import json
import re
from typing import Protocol

from pydantic import ValidationError

from market_ops_ingestion.pipelines.exceptions import ExtractionValidationError
from market_ops_ingestion.pipelines.models import ExtractedReceipt, ExtractionResult
from market_ops_ingestion.pipelines.prompts import PROMPT_VERSION, build_extraction_prompt

DEFAULT_EXTRACTION_MODEL = "gemini-3.5-flash-lite"

_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


class ExtractorLLM(Protocol):
    """Protocol for structured text-to-JSON extraction models."""

    def generate(self, prompt: str, *, model_name: str) -> str:
        """Return raw JSON text from the configured model."""


def _strip_json_fences(raw_output: str) -> str:
    """Remove optional markdown code fences around JSON output."""
    return _CODE_FENCE_RE.sub("", raw_output.strip()).strip()


class ReceiptExtractor:
    """Extracts and validates receipt observations with bounded retry feedback."""

    def __init__(
        self,
        llm: ExtractorLLM,
        *,
        model_name: str = DEFAULT_EXTRACTION_MODEL,
        max_retries: int = 2,
        prompt_version: str = PROMPT_VERSION,
    ) -> None:
        if max_retries < 0:
            raise ValueError("max_retries must be >= 0")
        self._llm = llm
        self._model_name = model_name
        self._max_retries = max_retries
        self._prompt_version = prompt_version

    def extract(self, raw_text: str) -> ExtractionResult:
        """Extract an ExtractedReceipt from untrusted text, retrying on schema errors."""
        if not raw_text or not raw_text.strip():
            raise ExtractionValidationError(
                "raw_text must not be empty",
                attempts=0,
                last_error="empty input",
            )

        feedback: str | None = None
        last_error = ""
        total_attempts = 1 + self._max_retries

        for attempt in range(1, total_attempts + 1):
            prompt = build_extraction_prompt(raw_text, validation_feedback=feedback)
            raw_response = self._llm.generate(prompt, model_name=self._model_name)
            cleaned = _strip_json_fences(raw_response)

            try:
                parsed = json.loads(cleaned, parse_float=str)
                if not isinstance(parsed, dict):
                    raise ValueError("top-level JSON value must be an object")
                receipt = ExtractedReceipt.model_validate(parsed)
                return ExtractionResult(
                    receipt=receipt,
                    prompt_version=self._prompt_version,
                    model_name=self._model_name,
                    attempts=attempt,
                )
            except (json.JSONDecodeError, ValidationError, ValueError) as exc:
                last_error = str(exc)
                feedback = last_error

        raise ExtractionValidationError(
            f"Extraction failed after {total_attempts} attempt(s): {last_error}",
            attempts=total_attempts,
            last_error=last_error,
        )
