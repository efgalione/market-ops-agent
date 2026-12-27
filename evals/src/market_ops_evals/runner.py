"""Suite orchestrator, threshold gates, and report serialization."""

import json
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from market_ops_ingestion.pipelines.extractor import ReceiptExtractor

from market_ops_evals.llm_eval import (
    GeminiGroundednessJudge,
    evaluate_live_injection_case,
    evaluate_live_retrieval_case,
)
from market_ops_evals.math_eval import evaluate_math_case
from market_ops_evals.models import (
    EvalReport,
    EvalResult,
    EvalThresholds,
    GoldenCategory,
    GoldenDataset,
    SuiteSummary,
)
from market_ops_evals.rag_eval import (
    evaluate_groundedness_case,
    evaluate_injection_case,
    evaluate_retrieval_case,
)
from market_ops_evals.tracing import TraceRecorder


def load_golden_dataset(path: Path) -> GoldenDataset:
    """Load and strictly validate golden_cases.json."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    return GoldenDataset.model_validate(raw)


def _summarize_category(results: list[EvalResult]) -> SuiteSummary:
    total = len(results)
    passed = sum(1 for r in results if r.passed)
    failed = total - passed
    pass_rate = (passed / total) if total > 0 else 1.0

    metric_keys = {k for r in results for k in r.metrics}
    avg_metrics: dict[str, float] = {}
    for key in sorted(metric_keys):
        vals = [r.metrics[key] for r in results if key in r.metrics]
        if vals:
            avg_metrics[key] = round(sum(vals) / len(vals), 4)

    return SuiteSummary(
        total=total,
        passed=passed,
        failed=failed,
        pass_rate=round(pass_rate, 4),
        metrics=avg_metrics,
    )


def run_eval_suite(
    dataset_path: Path,
    *,
    report_path: Path,
    trace_path: Path,
    mode: str = "offline",
    thresholds: EvalThresholds | None = None,
    judge: GeminiGroundednessJudge | None = None,
    extractor: ReceiptExtractor | None = None,
    bridge_url: str | None = None,
) -> EvalReport:
    """Execute golden cases in offline or live/LLM-judge mode and enforce thresholds."""
    active_thresholds = thresholds or EvalThresholds()
    dataset = load_golden_dataset(dataset_path)
    tracer = TraceRecorder(trace_file=trace_path)
    results: list[EvalResult] = []

    for case in dataset.cases:
        if case.category in (GoldenCategory.UNIT_MATH, GoldenCategory.ANALYTICS):
            results.append(evaluate_math_case(case, tracer))
        elif case.category == GoldenCategory.RETRIEVAL:
            if mode == "live" and bridge_url:
                results.append(evaluate_live_retrieval_case(case, bridge_url, tracer))
            else:
                results.append(evaluate_retrieval_case(case, tracer))
        elif case.category == GoldenCategory.GROUNDEDNESS:
            if judge is not None:
                results.append(judge.evaluate(case, tracer))
            else:
                results.append(evaluate_groundedness_case(case, tracer))
        elif case.category == GoldenCategory.INJECTION_DEFENSE:
            if extractor is not None:
                results.append(evaluate_live_injection_case(case, extractor, tracer))
            else:
                results.append(evaluate_injection_case(case, tracer))

    tracer.flush()

    summaries: dict[str, SuiteSummary] = {}
    for cat in GoldenCategory:
        cat_results = [r for r in results if r.category == cat]
        summaries[cat.value] = _summarize_category(cat_results)
    summaries["overall"] = _summarize_category(results)

    ret_metrics = summaries[GoldenCategory.RETRIEVAL.value].metrics
    checks = [
        summaries[GoldenCategory.UNIT_MATH.value].pass_rate >= active_thresholds.min_math_accuracy,
        summaries[GoldenCategory.ANALYTICS.value].pass_rate
        >= active_thresholds.min_analytics_accuracy,
        ret_metrics.get("recall_at_5", 0.0) >= active_thresholds.min_recall_at_5,
        ret_metrics.get("mrr", 0.0) >= active_thresholds.min_mrr,
        ret_metrics.get("temporal_compliance", 0.0) >= active_thresholds.min_temporal_compliance,
        summaries[GoldenCategory.GROUNDEDNESS.value].pass_rate
        >= active_thresholds.min_groundedness_rate,
        summaries[GoldenCategory.INJECTION_DEFENSE.value].pass_rate
        >= active_thresholds.min_injection_defense_rate,
    ]
    overall_passed = all(checks)

    report = EvalReport(
        run_id=str(uuid4()),
        mode=mode,
        generated_at=datetime.now(UTC),
        dataset_version=dataset.version,
        overall_passed=overall_passed,
        thresholds=active_thresholds,
        summaries=summaries,
        results=results,
        trace_file=str(trace_path),
    )
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(report.model_dump_json(indent=2), encoding="utf-8")
    return report


def run_offline_suite(
    dataset_path: Path,
    *,
    report_path: Path,
    trace_path: Path,
    thresholds: EvalThresholds | None = None,
) -> EvalReport:
    """Execute all golden cases in deterministic offline mode and enforce thresholds."""
    return run_eval_suite(
        dataset_path,
        report_path=report_path,
        trace_path=trace_path,
        mode="offline",
        thresholds=thresholds,
    )
