# market-ops-agent

A **Household Grocery & Pharmacy Price Intelligence Agent** built with **Strands Agents** (TypeScript), **Haystack** (Python), and **PostgreSQL + pgvector**.

The system tracks recurring household purchases across categories (`drogueria`, `alimento`, `feria`, `higiene`, `cuidado_personal`, `carnes`, `congelados`, etc.), normalizes unit prices (`$/kg`, `$/L`, `$/unit`), compares merchants and channels, and recommends an optimized shopping basket split.

## Core Architectural Principles

1. **Deterministic Layer (SQL / Python):** Unit normalization (`Decimal` arithmetic), price history, purchase cadence modeling, basket optimization heuristics, and anomaly thresholds. The LLM is never used for arithmetic or deterministic business rules.
2. **Hybrid RAG & Ingestion Layer (Haystack + pgvector):** Ingestion pipelines for unstructured receipts, catalogs, and promotions; strict schema extraction (`extra="forbid"`) with validation retries; canonical entity resolution; metadata filtering (`category`, `merchant`, `valid_from`, `valid_to`); and dense + lexical (`tsvector`/BM25) hybrid retrieval with reranking.
3. **Agentic Orchestration Layer (Strands Agents):** Bounded `@tool` design with Zod-validated schemas, context engineering (token/row budgets), prompt-injection defense for untrusted data, audit hooks, and Human-in-the-Loop (HITL) approval gates before mutating state.

## Architecture Diagram

```mermaid
flowchart LR
    User["User (CLI)"] --> Agent["Strands Agent (TypeScript)"]
    Agent -->|"Zod-validated tools + HITL"| API["FastAPI REST Bridge"]

    subgraph PythonServices["Python Services (services/ingestion)"]
        API --> Det["Deterministic Engine (Decimal math, cadence, basket split)"]
        API --> RAG["Haystack Hybrid RAG (Dense + BM25 + RRF)"]
        Ingest["Haystack Ingestion Pipeline"] -->|"Structured extraction + dedup"| DB
    end

    Det --> DB["PostgreSQL + pgvector"]
    RAG --> DB
    Evals["Offline Evals (evals/)"] -.->|"Groundedness & math checks"| Agent
    Evals -.-> RAG
```

## Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant A as Strands Agent (TS)
    participant B as FastAPI Bridge (Py)
    participant D as Deterministic Engine
    participant R as Hybrid RAG (Haystack)
    participant DB as PostgreSQL + pgvector

    Note over R,DB: Ingestion Flow (Receipts / Catalogs / Promos)
    R->>R: Structured LLM extraction + entity resolution
    R->>DB: Idempotent upsert (observations + HNSW embeddings)

    Note over U,DB: Query & Basket Optimization Flow
    U->>A: Ask for price check or basket split
    A->>B: search_price_evidence (filtered by category/merchant/dates)
    B->>R: Dense + tsvector/BM25 search + RRF
    R->>DB: Query pgvector + metadata filters
    DB-->>A: Bounded top-K evidence
    A->>B: compute_basket_split / flag_price_spike
    B->>D: Exact Decimal math & rolling-window checks
    D-->>A: Deterministic split & anomaly flags
    A-->>U: Recommendation + HITL confirmation before state mutation
```

## AI Patterns Used

- **Deterministic vs. Probabilistic Boundary:** Offloads all unit-price normalization, rolling-window anomaly detection, cadence math, and basket optimization to deterministic Python/SQL (`Decimal`), never the LLM.
- **Hybrid RAG with Temporal Metadata Filtering:** Combines dense vector similarity (`pgvector` HNSW) with lexical search (`tsvector`/BM25), Reciprocal Rank Fusion (RRF), and `valid_from`/`valid_to` filters to prevent stale promotions.
- **Strict Structured Extraction & Model Routing:** Uses versioned prompts, strict schemas (`extra="forbid"`), validation retries, and fast/cheap models for receipt/promo extraction before persistence.
- **Canonical Entity Resolution & Idempotent Ingestion:** Deduplicates messy merchant/product names into `canonical_items` and uses content hashing/upserts to prevent duplicate observations on re-ingestion.
- **Bounded Tool Use & Context Engineering:** Exposes narrow, Zod-validated tools with strict token/row budgets instead of dumping raw database rows into the agent context.
- **Untrusted-Data Defense, Audit Hooks & HITL:** Separates untrusted receipt/catalog text from system instructions, logs tool calls via audit hooks, and requires Human-in-the-Loop approval before mutating state or cadences.
- **Offline Evaluation & Tracing:** Validates groundedness, faithfulness, and deterministic math regressions against a golden dataset in `evals/`.

## Key SDKs & Frameworks for AI Engineering

| SDK / Framework | Layer | AI Engineering Role |
| :--- | :--- | :--- |
| **Strands Agents SDK (TS)** | Agentic Orchestration | Bounded `@tool` execution, context budgets, audit hooks, and HITL confirmation gates. |
| **Haystack (`pgvector-haystack`)** | Ingestion & Hybrid RAG | Receipt/catalog ingestion pipelines, embedding/chunking, metadata filtering, and dense + BM25/RRF retrieval. |
| **PostgreSQL + `pgvector`** | Relational & Vector Store | HNSW vector indexing, `tsvector` lexical search, `CHECK` constraints, and time-series price observations. |
| **Pydantic (Py) & Zod (TS)** | Schema & Contracts | Strict structured LLM extraction (`extra="forbid"`), validation retries, and typed tool/API boundaries. |
| **FastAPI** | Service Boundary | Exposes deterministic Python analytics and Haystack retrieval to the TypeScript agent over REST. |

## Tech Stack

- **Python 3.11+:** `uv` / `poetry`, `pydantic`, `pytest`, `ruff`, Haystack (`pgvector-haystack`), FastAPI
- **TypeScript (Node.js 20+):** Strands Agents SDK, `zod`, `vitest`, `eslint`
- **Database & Infra:** Docker Compose with `pgvector/pgvector` (PostgreSQL + `pgvector`)

## Planned Repository Structure

```text
market-ops-agent/
├── .agents/skills/
│   └── agent-rag-openspec/   # Reusable Agent + Hybrid RAG OpenSpec workflow skill
├── openspec/                 # Phase specifications, proposals, and acceptance criteria
├── services/
│   ├── ingestion/            # Python: Haystack pipelines, extractors, deterministic pricing, FastAPI bridge
│   └── agent/                # TypeScript: Strands agent, Zod-validated tools, hooks, HITL
├── db/                       # SQL schemas, migrations, and seed data
├── evals/                    # Golden dataset and offline evaluation scripts
└── initial_prompt.md         # Project kickoff prompt and roadmap
```

## Development Workflow (OpenSpec & Atomic PRs)

This project is built incrementally in **phases**, with **one atomic PR per phase**:

1. **Sync & Branch:** `git checkout -b phase-X/<slug>` from an up-to-date `main` (confirming the previous phase PR is merged).
2. **Commit 1 — `docs(spec): propose phase X - <title>`:** OpenSpec proposal only (problem statement, schemas/contracts, tool signatures, edge cases, non-goals, acceptance criteria). Wait for explicit approval before implementing.
3. **Commit 2 — `feat(phase-X): implement <title>`:** Minimal, well-tested implementation satisfying the OpenSpec acceptance criteria.
4. **Subsequent commits (if needed) — `fix(phase-X): ...`:** Targeted fixes from review, testing, or evals.

### Incremental Roadmap

- **Phase 1A:** Docker + PostgreSQL/`pgvector` setup, relational schema (`categories`, `canonical_items`, `price_observations`), and seed data.
- **Phase 1B:** Python project setup, deterministic `Decimal` unit-price normalizer, and unit tests.
- **Phase 2A:** Haystack ingestion pipeline, `PgvectorDocumentStore`, strict structured extraction, HNSW indexing, and entity deduplication.
- **Phase 2B:** Metadata filtering and hybrid retrieval (dense + lexical `tsvector`/BM25 + RRF/reranking).
- **Phase 3A:** Python deterministic analytics engine (`get_price_history`, `compute_basket_split`, `flag_price_spike`) + FastAPI REST bridge.
- **Phase 3B:** TypeScript Strands Agent CLI with bounded Zod tools, context budgets, audit hooks, and HITL gates.
- **Phase 4:** Replenishment cadence detection, preference memory, and idempotent re-ingestion.
- **Phase 5:** Offline evaluation harness (`evals/` golden dataset), groundedness checks, deterministic math assertions, and tracing.

## Workspace Skill: `agent-rag-openspec`

This repository includes a reusable workspace skill at [`.agents/skills/agent-rag-openspec/SKILL.md`](.agents/skills/agent-rag-openspec/SKILL.md) that encodes the Agent + Hybrid RAG architectural boundaries and OpenSpec + atomic PR workflow so coding agents can follow or adapt it across phases and other Agent + RAG projects.
