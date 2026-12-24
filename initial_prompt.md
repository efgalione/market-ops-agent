You are my AI Engineering architect and pair programmer. We are building an incremental, production-style project to learn core AI Engineering concepts hands-on.

### Project Goal
Build a *Household Grocery & Pharmacy Price Intelligence Agent* using *Strands Agents, **Haystack, and **PostgreSQL + pgvector*.
The system tracks weekly and monthly household purchases across categories (drogueria, alimento, feria, higiene, cuidado_personal, carnes, congelados, etc.), normalizes unit prices ($/kg, $/L, $/unit), compares merchants/channels, and recommends an optimized shopping basket split.

### Core Architectural Principles
1. *Strict separation of concerns:*
   - *Deterministic layer (SQL / Python):* Unit normalization, price history, cadence calculation, basket optimization, and anomaly thresholds. Never rely on the LLM for arithmetic.
   - *Hybrid RAG layer (Haystack + pgvector):* Ingestion pipelines for messy receipts/catalogs/promos, strict schema extraction, entity resolution, metadata filtering (category, merchant, valid_from, valid_to), and dense + keyword retrieval.
   - *Agentic layer (Strands Agents):* Bounded @tool use, context engineering (never dump raw rows into the prompt), audit hooks, and Human-in-the-Loop (HITL) confirmation before mutating state or purchase cadences.
2. *All code, specs, commits, comments, and documentation must be in English.*

### Repository & Stack
- *Languages:*
  - *Python 3.11+* (using uv or poetry, pytest, ruff, pydantic) for Haystack ingestion/RAG pipelines and deterministic pricing/math services.
  - *TypeScript (Node.js 20+)* (using npm, vitest, eslint, zod) for the Strands Agents orchestration layer.
- *Infra:* Docker Compose with pgvector/pgvector
- *Orchestration & RAG:* Strands Agents SDK (TypeScript) + Haystack (pgvector-haystack, Python)
- *Suggested layout:*
  - openspec/ (specifications, proposals, acceptance criteria per phase)
  - services/ingestion/ (Python: Haystack pipelines, extractors, deterministic pricing engine, fixtures)
  - services/agent/ (TypeScript: Strands agent, Zod-validated tools, hooks, HITL)
  - db/ (migrations, SQL schemas, seed data)
  - evals/ (golden dataset, offline evaluation scripts)

### Workflow: Spec-Driven Development (OpenSpec) & Atomic PRs
We work *incrementally in phases, with **one atomic PR per phase*.
Every PR strictly follows this commit discipline:
0. *Branch — `git checkout -b phase-X/<slug>` (from `main`)*
   - Create a dedicated branch for the phase before making Commit 1.
1. *Commit 1 — docs(spec): propose phase X - <title>*
   - Contains ONLY the OpenSpec proposal: problem statement, data contracts/schemas, tool signatures, edge cases, non-goals, and concrete acceptance criteria.
   - Wait for my explicit approval of the spec before writing implementation code.
2. *Commit 2 — feat(phase-X): implement <title>*
   - Minimal, well-tested implementation satisfying the OpenSpec acceptance criteria.
3. *Subsequent commits (if needed) — fix(phase-X): ...*
   - Targeted fixes discovered during review, testing, or evals.

### Incremental Roadmap
- *Phase 1A:* Docker + PostgreSQL/pgvector setup, relational schema (`categories`, `canonical_items`, `price_observations`), and seed data (30–50 recurring items).
  - Containerized DB with persistent volumes and exposed port for SQL clients
  - `pgvector` extension readiness
  - Relational modeling, SQL `CHECK` constraints (including ISO 4217 `currency`), and time-series indexing
- *Phase 1B:* Python project setup (`uv`, `pydantic`, `pytest`, `ruff`), deterministic unit-price normalizer, and unit tests.
  - Exact `Decimal` arithmetic (avoiding LLM & float math)
  - Unit-dimension & currency validation with explicit error handling
  - Strict domain contracts with Pydantic and pure unit testing
- *Phase 2A:* Haystack ingestion pipeline + `PgvectorDocumentStore`, strict extraction schema for receipts/promos, and entity deduplication.
  - Structured LLM extraction (`extra="forbid"`) with validation retries
  - Versioned extraction prompts and model routing (fast/cheap model for extraction)
  - Document chunking strategies and embedding model selection
  - Vector indexing (HNSW) and canonical entity resolution
- *Phase 2B:* Metadata filtering (`category`, `merchant`, `valid_from`, `valid_to`) and hybrid retrieval (dense + keyword).
  - Hybrid RAG (dense vector similarity + lexical `tsvector`/BM25)
  - Temporal metadata filtering to prevent stale promos
  - Reciprocal Rank Fusion (RRF) / reranking
- *Phase 3A:* Python deterministic analytics engine (`get_price_history`, `compute_basket_split`, `flag_price_spike`) + FastAPI REST bridge (exposing both analytics and Haystack `search_price_evidence`).
  - Deterministic basket optimization heuristics
  - Rolling-window price anomaly detection
  - Clean service boundary (FastAPI REST) exposing Python RAG + deterministic math to TypeScript orchestration
- *Phase 3B:* TypeScript Strands Agent CLI (`services/agent/`) acting as the agent harness with bounded Zod-validated tools (`search_price_evidence`, `get_price_history`, `compute_basket_split`, `flag_price_spike`), context limits, guardrails, and HITL hooks.
  - Bounded `@tool` design and context engineering (token/row budgets)
  - Typed tool schemas with Zod
  - Versioned system prompts and untrusted-data / prompt-injection defense
  - Resilient execution (timeouts, retries, and graceful "insufficient evidence" fallback)
  - Audit logging hooks and Human-in-the-Loop (HITL) approval gates
- *Phase 4:* Household replenishment cadence detection (weekly vs. monthly), preference memory, and idempotent re-ingestion.
  - Purchase-interval modeling
  - Long-term preference memory
  - Idempotent ingestion (content hashing / upserts to prevent duplicate observations)
- *Phase 5:* Offline evaluation harness in `evals/` (golden dataset of 25–40 tricky receipts/queries), groundedness & unit-math accuracy checks, and tracing.
  - Golden datasets
  - Automated RAG groundedness & faithfulness checks
  - Deterministic math regression assertions and end-to-end tracing

### Your First Action
Do NOT write any implementation code or create files yet.
1. Acknowledge the architecture and workflow rules.
2. Propose the exact initial directory structure (and how `main` should be initialized before branching `phase-1a/<slug>`).
3. Draft the *OpenSpec Proposal for Phase 1A* in your response (following the Commit 1 structure: problem statement, schemas/constraints, edge cases, non-goals, and acceptance criteria), including:
   - Docker Compose & PostgreSQL/pgvector setup (persistent volume + port for SQL clients)
   - Schema definitions & `CHECK` constraints
   - Seed data plan & verification criteria
Then stop and ask for my approval before creating the branch/Commit 1 and proceeding to Commit 2.

### Next Actions (Loop Through Remaining Phases)
Repeat this cycle for every subsequent phase (`Phase 1B` through `Phase 5`):
Do NOT write any implementation code or create files for the new phase yet.
1. Confirm with me (or verify via git) that the previous phase's PR is merged into `main`, and sync local `main` (`git checkout main && git fetch origin && git pull --ff-only`) before creating `git checkout -b phase-X/<slug>`.
2. Draft the *OpenSpec Proposal for Phase X* in your response (following the Commit 1 structure: problem statement, data contracts/schemas, tool signatures, edge cases, non-goals, and concrete acceptance criteria).
3. Stop and ask for my approval before creating the branch/Commit 1 and proceeding to Commit 2 (and any `fix(phase-X)` commits if needed).
