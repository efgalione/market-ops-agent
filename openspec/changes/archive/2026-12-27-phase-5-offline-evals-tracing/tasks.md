# Tasks: Phase 5 — Offline Evaluation Harness & End-to-End Tracing

- [ ] 1. Scaffold `evals/` Python project (`pyproject.toml`, `src/market_ops_evals/`) and define strict Pydantic (`extra="forbid"`) models (`GoldenCase`, `GoldenDataset`, `EvalResult`, `EvalReport`, `TraceSpan`).
- [ ] 2. Author the 30-case curated golden dataset in `evals/datasets/golden_cases.json` covering `unit_math`, `retrieval`, `analytics`, `groundedness`, and `injection_defense`.
- [ ] 3. Implement `math_eval.py` (exact `Decimal` unit-price, basket-split, spike, cadence, and error-code assertions) and `rag_eval.py` (Recall@5, MRR, temporal `valid_from`/`valid_to` compliance, deterministic groundedness/abstention, and prompt-injection checks).
- [ ] 4. Implement `tracing.py` (`TraceSpan` JSONL writer/reader) and `run_evals.py` CLI (`--mode offline|live`, `--report`, `NO_COLOR`-aware summary, threshold exit codes).
- [ ] 5. Add `X-Trace-Id` middleware to `services/ingestion/src/market_ops_ingestion/api/app.py` and optional `trace_id` support to `services/agent/src/hooks/auditHook.ts` with unit tests.
- [ ] 6. Add comprehensive unit tests under `evals/tests/` (>= 90% coverage), wire `evals` checks into `.github/workflows/ci.yml`, and verify all repo CI checks (`pytest --cov`, `ruff`, `vitest`, `eslint`, `tsc`, `playwright`, `openspec validate --all --strict --no-interactive`).
