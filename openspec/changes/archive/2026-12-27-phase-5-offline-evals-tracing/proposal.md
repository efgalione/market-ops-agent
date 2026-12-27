# Proposal: Phase 5 — Offline Evaluation Harness & End-to-End Tracing

## Why

Phases 1–4 delivered deterministic unit-price normalization, Haystack hybrid RAG ingestion and retrieval, deterministic analytics (price history, basket split, spike detection, replenishment cadence), preference memory, and the TypeScript Strands Agent CLI. However, there is currently no automated offline evaluation harness in `evals/` to measure regression across:
- Exact `Decimal` unit-price, basket-split, spike, and cadence math on tricky inputs.
- Hybrid RAG retrieval quality (Recall@K, MRR) and temporal/metadata filter compliance (`valid_from` / `valid_to`).
- Groundedness, faithfulness, insufficient-evidence abstention, and prompt-injection defense.
- End-to-end execution tracing across Python (`services/ingestion`) and TypeScript (`services/agent`).

## What Changes

- Create `evals/` with a curated golden dataset (`evals/datasets/golden_cases.json`) of 30 tricky cases covering unit math, hybrid retrieval, deterministic analytics/cadence, groundedness/abstention, and prompt-injection payloads.
- Implement `evals/src/market_ops_evals/` with strict Pydantic (`extra="forbid"`) schemas (`GoldenCase`, `GoldenDataset`, `EvalReport`, `TraceSpan`), deterministic math evaluators, RAG retrieval/groundedness/injection evaluators, JSONL tracing utilities, and a CLI entrypoint (`evals/run_evals.py`) supporting `offline` (CI default) and `live` modes.
- Add lightweight, backwards-compatible trace correlation (`X-Trace-Id` HTTP header middleware in `services/ingestion/src/market_ops_ingestion/api/app.py` and optional `trace_id` field on `AuditEvent` in `services/agent/src/hooks/auditHook.ts`).
- Add unit tests under `evals/tests/` (>= 90% coverage) and wire the offline evaluation suite into `.github/workflows/ci.yml`.

## Non-Goals

- External paid observability or tracing SaaS integrations (e.g., LangSmith, Datadog).
- Mandatory live LLM calls in CI (CI runs deterministically in `offline` mode without external API keys).
- React User UI/UX (`services/web/`) — deferred to Phase 6.
