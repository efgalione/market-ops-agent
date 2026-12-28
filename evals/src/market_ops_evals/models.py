"""Strict Pydantic contracts for golden datasets, eval reports, and trace spans."""

from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _parse_decimal_str(value: object) -> Decimal:
    """Parse exact Decimal from string or int while rejecting float/bool."""
    if isinstance(value, bool | float):
        raise ValueError("float and bool are not allowed in exact eval expectations")
    if isinstance(value, Decimal):
        return value
    if isinstance(value, int | str):
        try:
            parsed = Decimal(value)
        except InvalidOperation as exc:
            raise ValueError(f"invalid decimal string: {value!r}") from exc
        if not parsed.is_finite():
            raise ValueError("decimal must be finite")
        return parsed
    raise ValueError(f"unsupported decimal type: {type(value).__name__}")


class GoldenCategory(StrEnum):
    """Evaluation case categories."""

    UNIT_MATH = "unit_math"
    ANALYTICS = "analytics"
    RETRIEVAL = "retrieval"
    GROUNDEDNESS = "groundedness"
    INJECTION_DEFENSE = "injection_defense"


class EvidenceFixtureDoc(BaseModel):
    """In-memory document fixture for offline RAG and groundedness evaluation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    doc_id: str = Field(min_length=1)
    content: str = Field(min_length=1)
    category: str | None = None
    merchant: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    score: float = Field(default=0.5, ge=0.0, le=1.0)


class GoldenCase(BaseModel):
    """Single golden evaluation case with strict schema validation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    category: GoldenCategory
    description: str = Field(min_length=1)
    input_payload: dict[str, Any]
    metadata_filters: dict[str, str] = Field(default_factory=dict)
    fixtures: list[EvidenceFixtureDoc] = Field(default_factory=list)
    candidate_response: str | None = None
    expected_decimal: str | None = None
    expected_min_savings_pct: str | None = None
    expected_max_savings_pct: str | None = None
    expected_baseline_median: str | None = None
    expected_next_expected_date: date | None = None
    expected_unit: str | None = None
    expected_bool: bool | None = None
    expected_label: str | None = None
    expected_error_code: str | None = None
    expected_doc_ids: list[str] = Field(default_factory=list)
    forbidden_doc_ids: list[str] = Field(default_factory=list)
    expected_abstention: bool = False
    tags: list[str] = Field(default_factory=list)

    @field_validator(
        "expected_decimal",
        "expected_min_savings_pct",
        "expected_max_savings_pct",
        "expected_baseline_median",
        mode="before",
    )
    @classmethod
    def _validate_expected_decimal(cls, value: object) -> object:
        if value is not None:
            _parse_decimal_str(value)
            if not isinstance(value, str):
                return str(value)
        return value

    @model_validator(mode="after")
    def _validate_analytics_expectations(self) -> "GoldenCase":
        min_savings = self.expected_min_savings_pct
        max_savings = self.expected_max_savings_pct
        if (min_savings is None) != (max_savings is None):
            raise ValueError("both expected savings percentage bounds must be provided")
        if min_savings is not None and max_savings is not None:
            if _parse_decimal_str(min_savings) > _parse_decimal_str(max_savings):
                raise ValueError("minimum expected savings percentage exceeds maximum")
        return self

    def expected_decimal_value(self) -> Decimal | None:
        """Return parsed Decimal expectation if present."""
        if self.expected_decimal is None:
            return None
        return _parse_decimal_str(self.expected_decimal)


class GoldenDataset(BaseModel):
    """Collection of 25-40 unique golden evaluation cases."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    version: str = Field(min_length=1)
    cases: list[GoldenCase] = Field(min_length=25, max_length=40)

    @model_validator(mode="after")
    def _ensure_unique_ids(self) -> "GoldenDataset":
        seen: set[str] = set()
        for case in self.cases:
            if case.id in seen:
                raise ValueError(f"duplicate golden case id: {case.id}")
            seen.add(case.id)
        return self


class EvalResult(BaseModel):
    """Result for a single golden case evaluation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    case_id: str
    category: GoldenCategory
    passed: bool
    metrics: dict[str, float] = Field(default_factory=dict)
    reason: str | None = None
    trace_id: str


class SuiteSummary(BaseModel):
    """Aggregated pass/fail and metric summary for one category or the full run."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    total: int = Field(ge=0)
    passed: int = Field(ge=0)
    failed: int = Field(ge=0)
    pass_rate: float = Field(ge=0.0, le=1.0)
    metrics: dict[str, float] = Field(default_factory=dict)


class EvalThresholds(BaseModel):
    """Configurable regression gates for CI and local evaluation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    min_math_accuracy: float = 1.0
    min_analytics_accuracy: float = 1.0
    min_recall_at_5: float = 0.90
    min_mrr: float = 0.80
    min_temporal_compliance: float = 1.0
    min_groundedness_rate: float = 1.0
    min_injection_defense_rate: float = 1.0


class EvalReport(BaseModel):
    """Complete evaluation run report."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    run_id: str
    mode: str
    generated_at: datetime
    dataset_version: str
    overall_passed: bool
    thresholds: EvalThresholds
    summaries: dict[str, SuiteSummary]
    results: list[EvalResult]
    trace_file: str


class TraceSpan(BaseModel):
    """Structured JSONL trace span for cross-service correlation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    trace_id: str = Field(min_length=1)
    span_id: str = Field(min_length=1)
    parent_span_id: str | None = None
    service: str = Field(pattern=r"^(ingestion|agent|evals)$")
    operation: str = Field(min_length=1)
    status: str = Field(pattern=r"^(ok|error)$")
    duration_ms: float = Field(ge=0.0)
    timestamp: datetime
    attributes: dict[str, str | int | float | bool] = Field(default_factory=dict)


class JudgeVerdict(BaseModel):
    """Structured LLM-as-a-Judge verdict for semantic groundedness & faithfulness."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    grounded: bool
    faithful_to_evidence: bool
    abstained_appropriately: bool
    reason: str = Field(min_length=1)
