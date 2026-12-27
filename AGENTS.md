# Repository Agent Rules (`market-ops-agent`)

Always follow these architectural and Git/OpenSpec workflow rules in every session, regardless of which skill or command is invoked.

## Core Architectural Principles

1. **Strict separation of concerns:**
   - **Deterministic layer (SQL / Python / pure domain logic):** Calculations, unit conversions, thresholds, state transitions, scheduling/cadence math, and optimization heuristics. Never rely on the LLM for arithmetic or deterministic business rules.
   - **Hybrid RAG & Ingestion layer (Haystack + PostgreSQL/pgvector):** Ingestion pipelines for unstructured inputs, strict schema extraction (`extra="forbid"`), entity resolution/deduplication, metadata filtering, and dense + lexical (`tsvector`/BM25) hybrid retrieval with RRF/reranking.
   - **Agentic orchestration layer:** Bounded `@tool` use with strict input/output schemas, context/row budgets, prompt-injection defense for untrusted data, audit hooks, and Human-in-the-Loop (HITL) confirmation before mutating state.
2. **Language hygiene:** Keep all code, specs, commits, comments, and documentation in English (unless the user explicitly requests otherwise).

## OpenSpec & Atomic PR Workflow

Every phase is delivered as an atomic PR on a dedicated branch from `main`. **Never commit phase work or OpenSpec archives directly to `main`.**

1. **Prerequisite:** Use the `openspec` CLI with the `spec-driven` schema (`proposal.md`, `specs/`, `design.md`, `tasks.md`). Never fall back to ad-hoc standalone proposals.
2. **Branching for a new phase (`phase-X/<slug>`):**
   - Confirm the previous phase PR and its archive PR are merged into `main`, sync `main`, then create `git checkout -b phase-X/<slug>`.
   - **Commit 1 — `docs(spec): propose phase X - <title>`:** Contains only `openspec/changes/<name>/` artifacts. Pause for user audit/amend (`git commit --amend`) before starting implementation.
   - **Commit 2 — `feat(phase-X): implement <title>`:** Minimal, well-tested implementation satisfying all OpenSpec acceptance criteria. Verify with `uv run pytest -v --cov` (90% coverage threshold), `uv run ruff check .`, `uv run ruff format --check .`, `uv build`, `npm run test:coverage` (90% coverage threshold), `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:e2e` (Playwright RAG+Agent E2E), and `openspec validate --all --strict --no-interactive` (zero warnings).
   - **Commit 3 (optional, if applicable) — `test(phase-X): add <feature> smoke test`:** Add a runnable manual smoke test (e.g., under `services/ingestion/examples/` or `services/agent/examples/`) with readable, `NO_COLOR`-aware ANSI colored terminal output when the phase introduces end-to-end flows or endpoints. Ask for user approval before committing.
   - **Commit 4 (optional, if applicable) — `docs(phase-X): add <guide>`:** Add a new technical documentation entry under `docs/` (and link it in `README.md`) if the phase justifies dedicated documentation. Ask for user approval before committing.
   - **If needed — `fix(phase-X)` / `ci(phase-X)`:** Targeted fixes for CI checks, review, or evals.
3. **Post-merge Archive PR (`chore/archive-phase-X`):**
   - After the phase PR is merged into `main`, sync `main` and create `git checkout -b chore/archive-phase-X`.
   - Archive the change (`openspec-archive-change` / `openspec archive`), sync delta specs into `openspec/specs/`, ensure any new main spec has a non-placeholder `## Purpose`, and verify `openspec validate --specs --strict` passes with zero warnings.
   - Commit as `chore(spec): archive phase X`.
4. **Commit message discipline:** Every commit must include a conventional title and a concise, informative description body summarizing the scope and key changes (never leave the body empty).
