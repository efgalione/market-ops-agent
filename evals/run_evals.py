"""CLI entrypoint for Market Ops offline and live evaluations."""

import argparse
import os
import sys
from pathlib import Path

import httpx

from market_ops_evals.runner import run_offline_suite


def _color(text: str, code: str) -> str:
    if os.getenv("NO_COLOR"):
        return text
    return f"\033[{code}m{text}\033[0m"


def main(argv: list[str] | None = None) -> int:
    """Run Market Ops evaluation suite and emit JSON report + terminal summary."""
    parser = argparse.ArgumentParser(description="Run Market Ops Agent evaluation suite.")
    parser.add_argument(
        "--mode",
        choices=("offline", "live"),
        default="offline",
        help="Execution mode (default: offline).",
    )
    parser.add_argument(
        "--dataset",
        type=Path,
        default=Path(__file__).resolve().parent / "datasets" / "golden_cases.json",
        help="Path to golden_cases.json.",
    )
    parser.add_argument(
        "--report",
        type=Path,
        default=Path(__file__).resolve().parent / "reports" / "latest.json",
        help="Output path for JSON evaluation report.",
    )
    parser.add_argument(
        "--trace-file",
        type=Path,
        default=Path(__file__).resolve().parent / "reports" / "traces.jsonl",
        help="Output path for JSONL trace spans.",
    )
    parser.add_argument(
        "--bridge-url",
        default=os.getenv("MARKET_OPS_BRIDGE_URL", "http://127.0.0.1:8000"),
        help="FastAPI bridge URL for --mode live.",
    )
    args = parser.parse_args(argv)

    if args.mode == "live":
        resp = httpx.get(f"{args.bridge_url.rstrip('/')}/health", timeout=5.0)
        resp.raise_for_status()

    report = run_offline_suite(
        args.dataset,
        report_path=args.report,
        trace_path=args.trace_file,
    )

    header = _color(
        f"Market Ops Evals ({report.mode}) — dataset v{report.dataset_version}",
        "1;36",
    )
    print(header)
    for name, summary in report.summaries.items():
        status_txt = _color("PASS", "32") if summary.failed == 0 else _color("FAIL", "31")
        print(
            f"  [{status_txt}] {name:<18} "
            f"{summary.passed}/{summary.total} (rate={summary.pass_rate:.2%}) "
            f"metrics={summary.metrics}"
        )

    for res in report.results:
        if not res.passed:
            print(_color(f"  FAIL {res.case_id}: {res.reason}", "31"))

    print(f"Report: {args.report}")
    print(f"Traces: {args.trace_file}")
    return 0 if report.overall_passed else 1


if __name__ == "__main__":
    sys.exit(main())
