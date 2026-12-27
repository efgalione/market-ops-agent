"""Structured JSONL tracing and correlation helpers for offline and live evals."""

import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from market_ops_evals.models import TraceSpan


class TraceRecorder:
    """In-memory and JSONL-backed span recorder."""

    def __init__(self, trace_file: Path | None = None) -> None:
        self._spans: list[TraceSpan] = []
        self._trace_file = trace_file

    @property
    def spans(self) -> list[TraceSpan]:
        """Return recorded spans."""
        return list(self._spans)

    @contextmanager
    def start_span(
        self,
        *,
        trace_id: str | None = None,
        parent_span_id: str | None = None,
        service: str = "evals",
        operation: str,
        attributes: dict[str, str | int | float | bool] | None = None,
    ) -> Iterator[dict[str, str | int | float | bool]]:
        """Record a timed span, capturing ok/error status automatically."""
        resolved_trace_id = trace_id or str(uuid4())
        span_id = str(uuid4())
        span_attrs: dict[str, str | int | float | bool] = dict(attributes or {})
        start = time.perf_counter()
        status = "ok"
        try:
            yield span_attrs
        except Exception as exc:
            status = "error"
            span_attrs["error_type"] = type(exc).__name__
            raise
        finally:
            duration_ms = round((time.perf_counter() - start) * 1000.0, 3)
            span = TraceSpan(
                trace_id=resolved_trace_id,
                span_id=span_id,
                parent_span_id=parent_span_id,
                service=service,
                operation=operation,
                status=status,
                duration_ms=duration_ms,
                timestamp=datetime.now(UTC),
                attributes=span_attrs,
            )
            self._spans.append(span)

    def flush(self) -> Path | None:
        """Write all recorded spans to JSONL if trace_file is configured."""
        if self._trace_file is None:
            return None
        self._trace_file.parent.mkdir(parents=True, exist_ok=True)
        with self._trace_file.open("w", encoding="utf-8") as handle:
            for span in self._spans:
                handle.write(span.model_dump_json() + "\n")
        return self._trace_file


def read_trace_spans(trace_file: Path) -> list[TraceSpan]:
    """Load and validate TraceSpan records from a JSONL file."""
    spans: list[TraceSpan] = []
    with trace_file.open("r", encoding="utf-8") as handle:
        for line in handle:
            stripped = line.strip()
            if stripped:
                spans.append(TraceSpan.model_validate_json(stripped))
    return spans
