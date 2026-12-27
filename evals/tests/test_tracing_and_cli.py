"""Unit tests for TraceRecorder JSONL persistence and run_evals CLI."""

import subprocess
import sys
from pathlib import Path

import pytest

from market_ops_evals.tracing import TraceRecorder, read_trace_spans


def test_trace_recorder_writes_and_reads_jsonl(tmp_path: Path) -> None:
    trace_file = tmp_path / "traces.jsonl"
    recorder = TraceRecorder(trace_file=trace_file)

    with recorder.start_span(service="evals", operation="op-ok") as attrs:
        attrs["count"] = 3

    with pytest.raises(RuntimeError, match="boom"):
        with recorder.start_span(service="evals", operation="op-err"):
            raise RuntimeError("boom")

    flushed = recorder.flush()
    assert flushed == trace_file
    spans = read_trace_spans(trace_file)
    assert len(spans) == 2
    assert spans[0].status == "ok"
    assert spans[0].attributes["count"] == 3
    assert spans[1].status == "error"
    assert spans[1].attributes["error_type"] == "RuntimeError"


def test_cli_offline_mode_succeeds(tmp_path: Path) -> None:
    evals_dir = Path(__file__).resolve().parents[1]
    report_path = tmp_path / "latest.json"
    trace_path = tmp_path / "traces.jsonl"
    proc = subprocess.run(
        [
            sys.executable,
            str(evals_dir / "run_evals.py"),
            "--mode",
            "offline",
            "--report",
            str(report_path),
            "--trace-file",
            str(trace_path),
        ],
        capture_output=True,
        text=True,
        env={"NO_COLOR": "1", "PATH": "/usr/bin:/bin"},
        check=False,
    )
    assert proc.returncode == 0
    assert "[PASS] overall" in proc.stdout
    assert report_path.exists()
    assert trace_path.exists()
