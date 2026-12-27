---
name: agent-rag-openspec
description: >-
  Guide incremental, spec-driven development (OpenSpec + atomic PRs) for
  production-style AI Agent + Hybrid RAG systems with strict separation between
  deterministic logic, retrieval/ingestion pipelines, and bounded agentic
  orchestration. Use when starting a new Agent + RAG project, adapting a
  multi-phase roadmap, proposing a phase OpenSpec, or executing the phase-by-phase
  Git PR workflow.
---

# Agent + Hybrid RAG: Spec-Driven Development (OpenSpec)

Use this workflow to build production-style **AI Agent + Hybrid RAG** projects incrementally, one atomic phase and PR at a time. Adapt the stack, domain entities, and phases to the user's specific project while preserving the core architectural boundaries and commit discipline.

---

## Core Architectural Principles

1. **Strict separation of concerns:**
   - **Deterministic layer (SQL / Python / pure domain logic):** Calculations, unit conversions, thresholds, state transitions, scheduling/cadence math, and optimization heuristics. **Never rely on the LLM for arithmetic or deterministic business rules.**
   - **Hybrid RAG & Ingestion layer (e.g., Haystack + PostgreSQL/pgvector):** Ingestion pipelines for messy unstructured inputs, strict schema extraction (`extra="forbid"` or equivalent) with validation retries, entity resolution/deduplication, metadata filtering, and dense + lexical (`tsvector`/BM25) hybrid retrieval with reranking.
   - **Agentic orchestration layer (e.g., Strands Agents / typed agent SDK):** Bounded `@tool` use with strict input/output schemas (Zod/Pydantic), context engineering (token/row budgets; never dump raw database rows into prompts), prompt-injection defense for untrusted data, audit hooks, and Human-in-the-Loop (HITL) confirmation before mutating state.
2. **Language hygiene:** Keep all code, specs, commits, comments, and documentation in English (unless the user explicitly requests otherwise).

---

## Generic Incremental Roadmap Blueprint

Adapt the phases and technologies to fit the project's domain:

- **Phase 1A — Infra & Data Foundation:** Containerized DB + vector extension (e.g., Docker Compose + `pgvector`), relational schema with `CHECK` constraints, time-series/vector indexing readiness, and domain seed data.
- **Phase 1B — Deterministic Core:** Project tooling, strict domain contracts (e.g., Pydantic), exact arithmetic (`Decimal` over `float`), explicit error handling, and pure unit tests.
- **Phase 2A — Ingestion & Structured Extraction:** Document/input ingestion pipeline, versioned extraction prompts, strict schema validation with retries, chunking/embedding strategy, vector indexing (e.g., HNSW), and canonical entity resolution.
- **Phase 2B — Hybrid Retrieval & Filtering:** Metadata filtering (category, source, temporal validity `valid_from`/`valid_to`), dense + lexical (`tsvector`/BM25) hybrid search, and Reciprocal Rank Fusion (RRF) / reranking.
- **Phase 3A — Analytics & Service Boundary:** Deterministic analytics/domain endpoints plus a clean API bridge (e.g., FastAPI REST) exposing both deterministic computations and RAG retrieval to the agent layer.
- **Phase 3B — Agent Harness & Guardrails:** Bounded, schema-validated tools, context/row budgets, versioned system prompts, resilient execution (timeouts, retries, graceful "insufficient evidence" fallback), audit logging hooks, and HITL approval gates.
- **Phase 4 — Longitudinal State & Idempotency:** Interval/cadence modeling, long-term preference memory, and idempotent re-ingestion (content hashing / upserts).
- **Phase 5 — Offline Evaluation & Tracing:** Golden dataset in `evals/`, two-tier evaluation (`--mode offline` deterministic CI gate for math/retrieval/groundedness/injection + `--mode live` / `--judge` LLM-in-the-loop & LLM-as-a-Judge when `GEMINI_API_KEY` is set), and end-to-end tracing.
- **Phase 6 — React + Tailwind CSS User UI/UX:** Interactive React + Tailwind CSS frontend (`services/web/`) for input ingestion, evidence search & unit-price history views, basket split visualization, and Human-in-the-Loop (HITL) confirmation flows.

---

## Workflow: OpenSpec & Atomic PRs

### Mandatory Prerequisite: OpenSpec CLI
Before starting any phase, kickoff, or spec authoring:
1. Check if the `openspec` CLI is available (`openspec --version`).
2. If it is not installed, **install it automatically** (`npm install -g @fission-ai/openspec`) and verify with `openspec --version && openspec list --json`.
3. Do **not** fall back to ad-hoc standalone `proposal.md` files; every phase must use the full OpenSpec `spec-driven` artifact set (`proposal.md`, `specs/<capability>/spec.md`, `design.md`, and `tasks.md`).

Every phase is delivered as **one atomic PR** following this exact discipline (every commit **must** include both a conventional title and a concise, informative commit description body summarizing the key changes and scope — never leave the description empty):

0. **Sync & Branch — `git checkout -b phase-X/<slug>` (from `main`)**
   - *First phase only:* Ensure `main` has an initial base commit (repo layout, `.gitignore`, `README.md`) before branching.
   - *Subsequent phases:* Confirm the previous phase's PR is merged into `main`, then sync (`git checkout main && git fetch origin && git pull --ff-only`) before creating the new branch.
1. **Commit 1 — `docs(spec): propose phase X - <title>`**
   - Contains **ONLY** the OpenSpec change artifacts (`openspec/changes/<name>/` with `proposal.md`, `specs/`, `design.md`, and `tasks.md`): problem statement, data contracts/schemas, tool/API signatures, edge cases, non-goals, and concrete acceptance criteria.
   - **Audit & Amend Gate:** After Commit 1 is created, pause so the user can audit the OpenSpec artifacts. If adjustments are requested, update the artifacts and amend Commit 1 (`git commit --amend`). Do **not** start implementation or create Commit 2 until the user explicitly approves the audited Commit 1.
2. **Commit 2 — `feat(phase-X): implement <title>`**
   - Minimal, well-tested implementation satisfying every OpenSpec acceptance criterion.
   - Run the CI verification checks as part of the phase workflow: unit tests with 90% coverage threshold (`uv run pytest -v --cov`, `npm run test:coverage`), lint (`uv run ruff check .`, `npm run lint`), formatting/typecheck (`uv run ruff format --check .`, `npm run typecheck`), package builds (`uv build`, `npm run build`), Playwright E2E integration tests (`npm run test:e2e`), and strict OpenSpec validation (`openspec validate --all --strict --no-interactive`, no warnings allowed).
3. **Commit 3 (optional, if applicable) — `test(phase-X): add <feature> smoke test` (or `fix(phase-X): add ... smoke test`)**
   - Add a runnable manual smoke test (e.g., under `services/ingestion/examples/<feature>_smoke.py` or `services/agent/examples/`) with readable, `NO_COLOR`-aware ANSI colored terminal output when the phase introduces end-to-end flows, pipelines, or endpoints that benefit from manual verification against local services.
   - **Smoke Test Approval Gate:** Follow the same ask-before-committing pattern — after Commit 2, propose the manual smoke test (if applicable) and wait for explicit user approval before creating Commit 3.
4. **Commit 4 (optional, if applicable) — `docs(phase-X): add <guide>` (technical documentation update)**
   - Add a new technical documentation entry under `docs/` (and link it in `README.md`) when the phase introduces architecture, APIs, retrieval flows, or operational procedures that justify dedicated documentation.
   - **Docs Approval Gate:** Follow the same ask-before-committing pattern — propose the technical documentation entry (if the phase justifies it) and wait for explicit user approval before creating Commit 4.
5. **If needed at any point — `fix(phase-X)` / `ci(phase-X): ...`**
   - Targeted fixes for any failures surfaced by the CI checks (tests, lint, formatting, or strict OpenSpec validation), review, or evals, plus updates to `.github/workflows/ci.yml` when the phase introduces new checks or services (if applicable).
6. **Post-merge Archive PR — `git checkout -b chore/archive-phase-X` (from `main`) → `chore(spec): archive phase X`**
   - **Always archive in a separate follow-up PR** after the phase PR (`phase-X/<slug>`) is merged into `main` (and before branching the next phase).
   - Sync `main`, create `chore/archive-phase-X`, run `openspec archive <change-name> --yes` (or `openspec-archive-change`) so delta specs are merged into `openspec/specs/` and the change moves to `openspec/changes/archive/`, and open a dedicated archive PR.

---

## Execution Loop

### First Action (Project Kickoff)
Do **NOT** write any implementation code or create files yet:
1. Ensure the `openspec` CLI is installed (install `@fission-ai/openspec` automatically if missing and verify `openspec --version && openspec list --json`).
2. Acknowledge the architecture and workflow rules.
3. Propose the exact initial repository directory structure (and how `main` should be initialized before branching `phase-1a/<slug>`).
4. Draft the **OpenSpec Proposal for Phase 1A** in your response (covering the full `spec-driven` plan: `proposal.md`, `specs/`, `design.md`, and `tasks.md` with problem statement, schemas/constraints, edge cases, non-goals, and acceptance criteria).
5. Stop and ask for user approval before creating the branch / Commit 1. After Commit 1, pause for user audit (amending Commit 1 via `git commit --amend` if adjustments are requested) before proceeding to Commit 2.

### Next Actions (Loop Through Remaining Phases)
Repeat for every subsequent phase:
1. Confirm that both the previous phase's implementation PR and its separate `chore/archive-phase-X` PR are merged into `main` (so `openspec/specs/` is up to date), then sync local `main` (`git checkout main && git fetch origin && git pull --ff-only`) before creating `git checkout -b phase-X/<slug>`.
2. Do **NOT** write implementation code or create files for the new phase yet. Draft the **OpenSpec Proposal for Phase X** in your response (following the Commit 1 structure).
3. Stop and ask for user approval before creating the branch / Commit 1. After Commit 1, pause for user audit (amending Commit 1 via `git commit --amend` if adjustments are requested) and wait for explicit approval before proceeding to Commit 2. After Commit 2, if a manual smoke test applies, propose it and wait for explicit user approval before creating Commit 3; likewise, if the phase justifies a new technical documentation entry under `docs/`, propose it and wait for explicit user approval before creating Commit 4 (and any `fix(phase-X)` commits if needed).
