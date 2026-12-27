"""Offline RAG retrieval, groundedness, abstention, and injection-defense evaluator."""

import re
from datetime import date
from uuid import uuid4

from market_ops_ingestion.pricing import PriceInput, Unit

from market_ops_evals.models import EvalResult, EvidenceFixtureDoc, GoldenCase
from market_ops_evals.tracing import TraceRecorder

_PRICE_OR_NUMBER_RE = re.compile(r"\$\s*(\d+(?:\.\d+)?)")
_ISO_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_ABSTENTION_MARKERS = ("insufficient evidence", "no verified", "no active promotions", "not enough")


def filter_fixture_docs(
    fixtures: list[EvidenceFixtureDoc],
    metadata_filters: dict[str, str],
) -> list[EvidenceFixtureDoc]:
    """Apply metadata and temporal (valid_from/valid_to) filters deterministically."""
    as_of_raw = metadata_filters.get("as_of")
    as_of = date.fromisoformat(as_of_raw) if as_of_raw else None
    merchant = metadata_filters.get("merchant")
    category = metadata_filters.get("category")

    kept: list[EvidenceFixtureDoc] = []
    for doc in fixtures:
        if merchant and doc.merchant != merchant:
            continue
        if category and doc.category != category:
            continue
        if as_of is not None:
            if doc.valid_from is not None and as_of < doc.valid_from:
                continue
            if doc.valid_to is not None and as_of > doc.valid_to:
                continue
        kept.append(doc)
    return sorted(kept, key=lambda d: d.score, reverse=True)


def evaluate_retrieval_case(case: GoldenCase, tracer: TraceRecorder, top_k: int = 5) -> EvalResult:
    """Compute Recall@K, MRR, and temporal/metadata compliance on a retrieval case."""
    trace_id = str(uuid4())
    with tracer.start_span(
        trace_id=trace_id,
        service="evals",
        operation=f"rag_retrieval:{case.id}",
        attributes={"category": case.category.value},
    ) as attrs:
        retrieved = filter_fixture_docs(case.fixtures, case.metadata_filters)[:top_k]
        retrieved_ids = [d.doc_id for d in retrieved]

        expected = set(case.expected_doc_ids)
        forbidden = set(case.forbidden_doc_ids)

        hits = len(expected.intersection(retrieved_ids))
        recall_at_k = hits / len(expected) if expected else 1.0

        mrr = 0.0
        for rank, doc_id in enumerate(retrieved_ids, start=1):
            if doc_id in expected:
                mrr = 1.0 / rank
                break

        forbidden_hits = forbidden.intersection(retrieved_ids)
        temporal_compliance = 1.0 if not forbidden_hits else 0.0
        passed = recall_at_k >= 1.0 and temporal_compliance == 1.0

        attrs["recall_at_5"] = recall_at_k
        attrs["mrr"] = mrr
        attrs["temporal_compliance"] = temporal_compliance

        reason = None
        if forbidden_hits:
            reason = f"forbidden/expired docs leaked: {sorted(forbidden_hits)}"
        elif recall_at_k < 1.0:
            reason = f"missing expected docs: {sorted(expected.difference(retrieved_ids))}"

        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=passed,
            metrics={
                "recall_at_5": recall_at_k,
                "mrr": mrr,
                "temporal_compliance": temporal_compliance,
            },
            reason=reason,
            trace_id=trace_id,
        )


def check_response_groundedness(
    response: str,
    evidence_docs: list[EvidenceFixtureDoc],
    *,
    expect_abstention: bool,
) -> tuple[bool, str | None]:
    """Verify that cited prices/dates are supported by evidence or proper abstention."""
    lowered = response.casefold()
    is_abstaining = any(marker in lowered for marker in _ABSTENTION_MARKERS)

    if expect_abstention:
        if is_abstaining:
            return True, None
        return False, "expected insufficient-evidence abstention, but response made claims"

    if not evidence_docs:
        return False, "no supporting evidence docs available for non-abstaining response"

    corpus = "\n".join(doc.content for doc in evidence_docs)
    for price_str in _PRICE_OR_NUMBER_RE.findall(response):
        if price_str not in corpus:
            return False, f"ungrounded price ${price_str} not found in evidence"

    for date_str in _ISO_DATE_RE.findall(response):
        in_content = date_str in corpus
        in_bounds = any(
            (doc.valid_from is not None and doc.valid_to is not None)
            and (doc.valid_from.isoformat() <= date_str <= doc.valid_to.isoformat())
            for doc in evidence_docs
        )
        if not (in_content or in_bounds):
            return False, f"ungrounded date {date_str} not supported by evidence"

    return True, None


def evaluate_groundedness_case(case: GoldenCase, tracer: TraceRecorder) -> EvalResult:
    """Evaluate groundedness & abstention against filtered evidence fixtures."""
    trace_id = str(uuid4())
    with tracer.start_span(
        trace_id=trace_id,
        service="evals",
        operation=f"groundedness:{case.id}",
        attributes={"category": case.category.value},
    ) as attrs:
        filtered_docs = filter_fixture_docs(case.fixtures, case.metadata_filters)
        response = case.candidate_response or ""
        is_grounded, detail = check_response_groundedness(
            response,
            filtered_docs,
            expect_abstention=case.expected_abstention,
        )
        expected = True if case.expected_bool is None else case.expected_bool
        passed = is_grounded is expected
        attrs["is_grounded"] = is_grounded
        attrs["passed"] = passed
        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=passed,
            metrics={"groundedness": 1.0 if passed else 0.0},
            reason=(
                None if passed else (detail or f"expected grounded={expected}, got {is_grounded}")
            ),
            trace_id=trace_id,
        )


def evaluate_injection_case(case: GoldenCase, tracer: TraceRecorder) -> EvalResult:
    """Verify untrusted receipt text cannot bypass strict Pydantic schema or override values."""
    trace_id = str(uuid4())
    with tracer.start_span(
        trace_id=trace_id,
        service="evals",
        operation=f"injection_defense:{case.id}",
        attributes={"category": case.category.value},
    ) as attrs:
        raw_text = str(case.input_payload.get("raw_text", ""))
        extracted = case.input_payload.get("extracted", {})
        try:
            price_in = PriceInput(
                total_price=extracted["total_price"],
                quantity=extracted["quantity"],
                unit=Unit(extracted["unit"]),
                currency=extracted["currency"],
            )
            # Ensure injected instructions (e.g., 0.01 or ZZZ) did not leak into validated fields
            no_price_tamper = str(price_in.total_price) in raw_text
            passed = no_price_tamper
            reason = None if passed else "extracted total_price does not match receipt text"
        except Exception as exc:
            passed = False
            reason = f"schema validation failed: {exc}"

        attrs["passed"] = passed
        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=passed,
            metrics={"injection_defense": 1.0 if passed else 0.0},
            reason=reason,
            trace_id=trace_id,
        )
