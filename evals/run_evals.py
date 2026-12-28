"""CLI entrypoint for Market Ops offline and live/LLM-judge evaluations."""

import argparse
import os
import sys
from pathlib import Path

os.environ.setdefault("HAYSTACK_TELEMETRY_ENABLED", "False")

import httpx
from dotenv import load_dotenv
from market_ops_ingestion.pipelines.extractor import ReceiptExtractor

from market_ops_evals.llm_eval import GeminiGroundednessJudge
from market_ops_evals.runner import run_eval_suite


def _color(text: str, code: str) -> str:
    if os.getenv("NO_COLOR"):
        return text
    return f"\033[{code}m{text}\033[0m"


def main(argv: list[str] | None = None) -> int:
    """Run Market Ops evaluation suite and emit JSON report + terminal summary."""
    load_dotenv()

    parser = argparse.ArgumentParser(description="Run Market Ops Agent evaluation suite.")
    parser.add_argument(
        "--mode",
        choices=("offline", "live"),
        default="offline",
        help="Execution mode (default: offline).",
    )
    parser.add_argument(
        "--judge",
        action="store_true",
        help="Enable Gemini LLM-as-a-Judge (groundedness) and live ReceiptExtractor checks.",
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

    use_llm = args.judge or args.mode == "live"
    judge: GeminiGroundednessJudge | None = None
    extractor: ReceiptExtractor | None = None
    bridge_url: str | None = None

    if use_llm:
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            print(_color("ERROR: GEMINI_API_KEY is required for --judge / --mode live", "31"))
            return 2
        from market_ops_ingestion.pipelines.adapters import GeminiExtractorLLM

        gemini_llm = GeminiExtractorLLM(api_key=api_key)
        judge = GeminiGroundednessJudge(gemini_llm)
        extractor = ReceiptExtractor(gemini_llm)

    if args.mode == "live":
        resp = httpx.get(f"{args.bridge_url.rstrip('/')}/health", timeout=5.0)
        resp.raise_for_status()
        bridge_url = args.bridge_url

    report = run_eval_suite(
        args.dataset,
        report_path=args.report,
        trace_path=args.trace_file,
        mode=args.mode,
        judge=judge,
        extractor=extractor,
        bridge_url=bridge_url,
    )

    mode_label = f"{report.mode}+llm" if use_llm else report.mode
    header = _color(
        f"Market Ops Evals ({mode_label}) — dataset v{report.dataset_version}",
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
        elif res.reason and res.reason.startswith("approved (PoC fallback)"):
            print(_color(f"  WARN {res.case_id}: {res.reason}", "33"))

    print(f"Report: {args.report}")
    print(f"Traces: {args.trace_file}")
    return 0 if report.overall_passed else 1


if __name__ == "__main__":
    sys.exit(main())
