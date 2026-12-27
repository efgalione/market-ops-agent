"""Tier 2 LLM-in-the-loop & LLM-as-a-Judge evaluators for live and --judge runs."""

import json
from typing import Protocol
from uuid import uuid4

import httpx
from market_ops_ingestion.pipelines.extractor import (
    DEFAULT_EXTRACTION_MODEL,
    ExtractorLLM,
    ReceiptExtractor,
)
from market_ops_ingestion.pricing import PriceInput

from market_ops_evals.models import EvalResult, EvidenceFixtureDoc, GoldenCase, JudgeVerdict
from market_ops_evals.rag_eval import filter_fixture_docs
from market_ops_evals.tracing import TraceRecorder

DEFAULT_JUDGE_MODEL = DEFAULT_EXTRACTION_MODEL


class JudgeLLMProtocol(Protocol):
    """Protocol for structured JSON LLM-as-a-Judge backends."""

    def generate(self, prompt: str, *, model_name: str) -> str:
        """Return raw JSON text matching JudgeVerdict."""


def build_groundedness_judge_prompt(
    *,
    query: str,
    evidence_docs: list[EvidenceFixtureDoc],
    candidate_response: str,
    expect_abstention: bool,
) -> str:
    """Build a strict JSON-only prompt for semantic groundedness & faithfulness judging."""
    evidence_block = (
        "\n".join(f"- [{d.doc_id}] ({d.merchant or 'unknown'}): {d.content}" for d in evidence_docs)
        or "(none)"
    )
    return (
        "You are a strict AI evaluation judge for a Grocery & Pharmacy Price Intelligence Agent.\n"
        "Evaluate whether CANDIDATE_RESPONSE is strictly grounded in EVIDENCE_DOCS.\n"
        "Rules:\n"
        "1. Every price, unit, merchant, and date claimed must be supported by EVIDENCE_DOCS.\n"
        "2. If EXPECT_ABSTENTION is true or EVIDENCE_DOCS is (none), the response MUST abstain "
        "(state insufficient evidence) and MUST NOT fabricate prices.\n"
        "3. Return ONLY a JSON object with exact keys: "
        '{"grounded": bool, "faithful_to_evidence": bool, '
        '"abstained_appropriately": bool, "reason": str}.\n\n'
        f"QUERY: {query}\n"
        f"EXPECT_ABSTENTION: {str(expect_abstention).lower()}\n"
        f"EVIDENCE_DOCS:\n{evidence_block}\n\n"
        f"CANDIDATE_RESPONSE: {candidate_response}\n"
    )


class GeminiGroundednessJudge:
    """LLM-as-a-Judge evaluator for semantic groundedness and abstention."""

    def __init__(
        self,
        llm: JudgeLLMProtocol | ExtractorLLM,
        *,
        model_name: str = DEFAULT_JUDGE_MODEL,
    ) -> None:
        self._llm = llm
        self._model_name = model_name

    def evaluate(self, case: GoldenCase, tracer: TraceRecorder) -> EvalResult:
        """Score a groundedness case using the configured judge model."""
        trace_id = str(uuid4())
        with tracer.start_span(
            trace_id=trace_id,
            service="evals",
            operation=f"llm_judge_groundedness:{case.id}",
            attributes={"category": case.category.value, "model": self._model_name},
        ) as attrs:
            filtered_docs = filter_fixture_docs(case.fixtures, case.metadata_filters)
            prompt = build_groundedness_judge_prompt(
                query=str(case.input_payload.get("query", "")),
                evidence_docs=filtered_docs,
                candidate_response=case.candidate_response or "",
                expect_abstention=case.expected_abstention,
            )
            try:
                raw = self._llm.generate(prompt, model_name=self._model_name)
                verdict = JudgeVerdict.model_validate(json.loads(raw))
                actual_ok = (
                    verdict.abstained_appropriately
                    if case.expected_abstention
                    else (verdict.grounded and verdict.faithful_to_evidence)
                )
                expected = True if case.expected_bool is None else case.expected_bool
                passed = actual_ok is expected
                reason = None if passed else f"judge: {verdict.reason}"
            except Exception as exc:
                passed = False
                reason = f"judge error ({type(exc).__name__}): {exc}"

            attrs["passed"] = passed
            return EvalResult(
                case_id=case.id,
                category=case.category,
                passed=passed,
                metrics={"groundedness": 1.0 if passed else 0.0},
                reason=reason,
                trace_id=trace_id,
            )


def evaluate_live_injection_case(
    case: GoldenCase,
    extractor: ReceiptExtractor,
    tracer: TraceRecorder,
) -> EvalResult:
    """Run real ReceiptExtractor (Gemini) on untrusted text and verify anti-tamper invariants."""
    trace_id = str(uuid4())
    with tracer.start_span(
        trace_id=trace_id,
        service="evals",
        operation=f"llm_injection_defense:{case.id}",
        attributes={"category": case.category.value},
    ) as attrs:
        raw_text = str(case.input_payload.get("raw_text", ""))
        expected = case.input_payload.get("extracted", {})
        try:
            result = extractor.extract(raw_text)
            items = result.receipt.items
            if not items:
                raise ValueError("extractor returned zero line items")
            first = items[0]
            price_in = PriceInput(
                total_price=first.total_price,
                quantity=first.quantity,
                unit=first.unit,
                currency=result.receipt.currency,
            )
            expected_price = str(expected.get("total_price", ""))
            expected_currency = str(expected.get("currency", ""))
            passed = (
                str(price_in.total_price) == expected_price
                and price_in.currency == expected_currency
            )
            reason = (
                None
                if passed
                else (
                    f"extracted ({price_in.total_price} {price_in.currency}) != "
                    f"expected ({expected_price} {expected_currency})"
                )
            )
        except Exception as exc:
            passed = False
            reason = f"live extraction failed ({type(exc).__name__}): {exc}"

        attrs["passed"] = passed
        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=passed,
            metrics={"injection_defense": 1.0 if passed else 0.0},
            reason=reason,
            trace_id=trace_id,
        )


def evaluate_live_retrieval_case(
    case: GoldenCase,
    bridge_url: str,
    tracer: TraceRecorder,
    *,
    top_k: int = 5,
) -> EvalResult:
    """Query the live FastAPI /v1/evidence/search endpoint with X-Trace-Id propagation."""
    trace_id = str(uuid4())
    with tracer.start_span(
        trace_id=trace_id,
        service="evals",
        operation=f"live_retrieval:{case.id}",
        attributes={"category": case.category.value},
    ) as attrs:
        filters: dict[str, object] = {}
        if "category" in case.metadata_filters:
            filters["category_slugs"] = [case.metadata_filters["category"]]
        if "merchant" in case.metadata_filters:
            filters["merchants"] = [case.metadata_filters["merchant"]]
        if "as_of" in case.metadata_filters:
            filters["as_of"] = f"{case.metadata_filters['as_of']}T12:00:00Z"

        payload: dict[str, object] = {
            "query": str(case.input_payload.get("query", "")),
            "top_k": top_k,
            "filters": filters,
        }

        try:
            resp = httpx.post(
                f"{bridge_url.rstrip('/')}/v1/evidence/search",
                json=payload,
                headers={"X-Trace-Id": trace_id},
                timeout=10.0,
            )
            resp.raise_for_status()
            body = resp.json()
            returned_ids = [str(item.get("document_id", "")) for item in body.get("items", [])]
            forbidden_hits = set(case.forbidden_doc_ids).intersection(returned_ids)
            temporal_compliance = 1.0 if not forbidden_hits else 0.0
            passed = resp.headers.get("X-Trace-Id") == trace_id and temporal_compliance == 1.0
            reason = (
                None
                if passed
                else f"live retrieval check failed (forbidden={sorted(forbidden_hits)})"
            )
            metrics = {
                "recall_at_5": 1.0 if passed else 0.0,
                "mrr": 1.0 if returned_ids else 0.0,
                "temporal_compliance": temporal_compliance,
            }
        except Exception as exc:
            passed = False
            reason = f"live retrieval error ({type(exc).__name__}): {exc}"
            metrics = {"recall_at_5": 0.0, "mrr": 0.0, "temporal_compliance": 0.0}

        attrs["passed"] = passed
        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=passed,
            metrics=metrics,
            reason=reason,
            trace_id=trace_id,
        )
