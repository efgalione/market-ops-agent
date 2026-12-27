"""Runnable NO_COLOR-aware smoke test for Phase 5 offline evals and end-to-end tracing."""

import os
import sys
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient
from market_ops_ingestion.api.app import create_app

from market_ops_evals.runner import run_offline_suite
from market_ops_evals.tracing import read_trace_spans


def _style(text: str, ansi_code: str) -> str:
    if os.getenv("NO_COLOR"):
        return text
    return f"\033[{ansi_code}m{text}\033[0m"


def main() -> int:
    """Run the Phase 5 offline evals & X-Trace-Id smoke check."""
    evals_dir = Path(__file__).resolve().parents[1]
    dataset_path = evals_dir / "datasets" / "golden_cases.json"

    print(_style("=== Phase 5 Offline Evals & Tracing Smoke Test ===", "1;36"))

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_path = Path(tmp_dir)
        report_path = tmp_path / "smoke_report.json"
        trace_path = tmp_path / "smoke_traces.jsonl"

        report = run_offline_suite(
            dataset_path,
            report_path=report_path,
            trace_path=trace_path,
        )
        spans = read_trace_spans(trace_path)

        print(
            _style("[1/3] Golden Dataset:", "1;34"),
            f"v{report.dataset_version} ({report.summaries['overall'].total} cases)",
        )
        for name, summary in report.summaries.items():
            badge = _style("PASS", "32") if summary.failed == 0 else _style("FAIL", "31")
            print(f"      [{badge}] {name:<18} {summary.passed}/{summary.total}")

        print(
            _style("[2/3] TraceRecorder JSONL:", "1;34"),
            f"{len(spans)} spans recorded",
        )

        client = TestClient(create_app())
        trace_id = "smoke-trace-phase5-001"
        resp = client.get("/health", headers={"X-Trace-Id": trace_id})
        echoed = resp.headers.get("X-Trace-Id")
        print(
            _style("[3/3] FastAPI X-Trace-Id:", "1;34"),
            f"status={resp.status_code}, echoed={echoed}",
        )

        if not report.overall_passed or echoed != trace_id:
            print(_style("Smoke test FAILED", "1;31"))
            return 1

    print(_style("Smoke test PASSED", "1;32"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
