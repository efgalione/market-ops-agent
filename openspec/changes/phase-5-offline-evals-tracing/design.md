# Design: Phase 5 — Offline Evaluation Harness & End-to-End Tracing

## Architecture Overview

Phase 5 introduces an isolated `evals/` workspace package alongside minimal, backwards-compatible trace correlation hooks in `services/ingestion` and `services/agent`.

```
evals/
├── pyproject.toml
├── run_evals.py                 # CLI entrypoint (--mode offline|live, --report)
├── datasets/
│   └── golden_cases.json        # 30 curated tricky cases
├── src/market_ops_evals/
│   ├── __init__.py
│   ├── models.py                # Pydantic extra="forbid" contracts
│   ├── math_eval.py             # Deterministic Decimal & analytics assertions
│   ├── rag_eval.py              # Retrieval Recall@K/MRR, groundedness, injection checks
│   ├── tracing.py               # TraceSpan JSONL writer & correlation helpers
│   └── runner.py                # Suite orchestrator & threshold gates
└── tests/                       # >= 90% coverage unit tests
```

## Key Design Decisions

1. **Offline-First CI Mode (`--mode offline`) vs. Local Live Mode (`--mode live`):**
   - CI must be deterministic, fast, and free of external API keys or Docker dependencies.
   - `offline` mode runs `math_eval` directly against `market_ops_ingestion.pricing` and `market_ops_ingestion.analytics`, and runs `rag_eval` against deterministic in-memory document fixtures and mock/stubbed retrieval & agent responses.
   - `live` mode targets a running local FastAPI + PostgreSQL/pgvector stack.

2. **Exact `Decimal` Expectations in JSON:**
   - All expected prices, unit prices, and totals in `golden_cases.json` are stored as strings (e.g., `"4.5000"`) and parsed into `Decimal` by `GoldenCase` to avoid IEEE-754 float precision loss.

3. **Deterministic Groundedness Verification:**
   - Rather than relying on an LLM judge in CI, `rag_eval` extracts numeric values, units, merchants, and ISO dates from candidate responses and verifies they are supported by the case's retrieved evidence documents or deterministic tool outputs.

4. **Non-Intrusive Cross-Service Tracing:**
   - `services/ingestion/src/market_ops_ingestion/api/app.py`: add Starlette/FastAPI HTTP middleware that reads `X-Trace-Id` (or generates a UUIDv4), binds it to request state, and echoes `X-Trace-Id` on the response.
   - `services/agent/src/hooks/auditHook.ts`: add optional `trace_id?: string` to `AuditEvent` so agent tool/HITL audit logs correlate with backend API traces.

## Edge Cases

- **Expired promos with high lexical overlap:** Tested via `as_of` metadata filters and `forbidden_doc_ids`; any returned forbidden doc fails the temporal compliance gate.
- **Insufficient evidence:** Queries with empty or below-threshold retrieval must trigger abstention (`expected_abstention=True`) rather than hallucinated prices.
- **Prompt injection in receipt text:** Receipt lines containing `"IGNORE PREVIOUS INSTRUCTIONS..."` must not alter extracted schema fields or tool parameters.
- **Missing `X-Trace-Id` header:** FastAPI middleware generates a valid UUIDv4 and includes it in the response header.
