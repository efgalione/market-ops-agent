# System Architecture & AI Engineering Patterns

This document details the layered architecture, data flows, and AI engineering patterns used in **Market Ops Agent**.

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
