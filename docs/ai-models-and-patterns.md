# Market Ops Agent — AI Models, Patterns & System Flow

Map of where each Gemini model is used, which AI Engineering pattern applies, and where logic is 100% deterministic (without any LLM).

**Legend:**
- **Generative LLM** (`gemini-2.5-flash` / `gemini-2.5-pro`): Unstructured extraction and bounded agentic orchestration.
- **Embedding Model** (`gemini-embedding-001`): Dense vector representations for semantic similarity.
- **Deterministic Layer** (Python `Decimal` / SQL / RRF): Exact math, relational constraints, and rule-based logic.
- **Offline Evaluation** (`LLM-as-a-Judge`): Automated groundedness, faithfulness, and math regression checks.

---

## 1. System Flow: Where Each Model Enters

### Flow A — Receipt, Catalog & Promo Ingestion (Phase 2A)

```mermaid
flowchart LR
    Raw["Raw Receipt / Promo\nUnstructured text\n(Untrusted input)"] --> LLM["1. Fast LLM: gemini-2.5-flash\nJSON extraction (extra='forbid')\n+ Validation Retries (Pydantic)\n(Haystack Ingestion Pipeline)"]
    LLM --> Embed["2. Embedding: gemini-embedding-001\nText -> float[] vector\n+ Entity Resolution / Dedup\n(HNSW + tsvector index)"]
    Embed --> DB["PostgreSQL + pgvector\nRelational tables + CHECK constraints\nHNSW vectors + idempotent content"]
```

### Flow B — Query, Basket Optimization & HITL (Phase 2B, 3A, 3B)

```mermaid
flowchart LR
    User["User (CLI)\n'Where should I buy\nmilk and avocado?'"] --> Agent["3. Agent LLM: gemini-2.5-pro\nStrands Agents SDK (TypeScript)\nBounded @tool + Zod + Context Budget\nAudit Hooks + HITL Confirmation\n(Never performs arithmetic)"]
    Agent --> RAG["search_price_evidence (Hybrid RAG)\ngemini-embedding-001 (Dense) + BM25 (tsvector)\nvalid_from/valid_to filters + RRF / Reranker\n(FastAPI -> Haystack -> pgvector)"]
    Agent --> Det["Deterministic Layer (NO LLM)\nget_price_history · compute_basket_split\nflag_price_spike · Cadences (Decimal / SQL)\n(FastAPI -> Python Pure Math -> PostgreSQL)"]
    RAG --> DB["PostgreSQL + pgvector\nExact data + Evidence\nBounded Top-K to Agent"]
    Det --> DB
```

### Flow C — Offline Evaluation in CI / Local (Phase 5)

```mermaid
flowchart LR
    Golden["Golden Dataset\n(25-40 receipts/queries)"] --> Judge["5. LLM-as-a-Judge (gemini-2.5-pro)\n+ Deterministic Math Assertions (evals/)\nVerifies Groundedness, Faithfulness,\nand 0 Decimal calculation regressions"]
```

---

## 2. Complete Matrix of Models, Patterns & Real Examples

| Role / Component | Where It Is Used | Why This Model Here | AI Design Pattern | Input / Output Format | Gemini Model Name | Real Example |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Fast LLM**<br>Structured Extraction | **Phase 2A**<br>`services/ingestion/` (Haystack) | Reads messy receipts, catalogs, and promos and extracts strict JSON quickly and cheaply. | **Structured Output + Model Routing + Validation Retries** (`extra="forbid"`) | **In:** Raw text + versioned prompt.<br>**Out:** Strict JSON validated with Pydantic. | `gemini-2.5-flash`<br>*(or `gemini-2.5-flash-lite`)* | **In:** `"TIENDA INGLESA OMO LIQ 3L $U 579"`<br>**Out:** `{"merchant":"Tienda Inglesa", "currency":"UYU", "total_price":"579", "quantity":"3", "unit":"l"}` |
| **Embedding**<br>Vector Representation | **Phase 2A & 2B**<br>`services/ingestion/` + `pgvector` | Enables semantic search by meaning (synonyms/abbreviations) alongside lexical search (`tsvector`). | **Hybrid RAG (Dense + Sparse/BM25)** + **Temporal Metadata Filtering** | **In:** Receipt chunk or query.<br>**Out:** Fixed-dimension `float[]` vector (e.g., 768 or 1536). | `gemini-embedding-001` | **In:** `"jabon ropa oferta"`<br>**Out:** Vector matching `"Liquid Laundry Detergent 3L"` in `pgvector`. |
| **Primary LLM**<br>Orchestrator Agent | **Phase 3B**<br>`services/agent/` (Strands Agents TS) | Decides which `@tool` to call, enforces context budgets, resists prompt injection, and requests HITL confirmation. | **Bounded Tool Use + Context Engineering + HITL Guardrails** | **In:** Question + history + bounded tool output.<br>**Out:** Tool calls (Zod) or final Markdown answer. | `gemini-2.5-pro`<br>*(or `gemini-2.5-flash`)* | **In:** `"Where should I buy milk and avocado?"`<br>**Out:** Calls `search_price_evidence` + `compute_basket_split` and asks HITL before saving. |
| **Reranker**<br>Optional (Top-K) | **Phase 2B**<br>`services/ingestion/` (Retrieval) | Reorders retrieved candidates so only the most relevant top-K fit within the token budget. | **Two-Stage Retrieval & Reranking** *(or deterministic RRF)* | **In:** `(query, candidate_list)`.<br>**Out:** Reordered list with `[0..1]` score. | *N/A in standard Gemini API*<br>*(Deterministic RRF, Vertex `semantic-ranker`, or `bge-reranker`)* | **In:** 20 chunks from `pgvector` + BM25.<br>**Out:** Top 5 ordered prioritizing active promo for `"Whole Milk UHT 1L"`. |
| **Judge LLM**<br>Offline Evaluation | **Phase 5**<br>`evals/` | Automatically audits whether agent answers are faithful to retrieved evidence and never hallucinate prices. | **LLM-as-a-Judge (Groundedness & Faithfulness Eval)** | **In:** `{question, rag_evidence, answer}`.<br>**Out:** JSON verdict and score. | `gemini-2.5-pro` | **In:** Answer `"Milk $52 UYU at Tata"` vs evidence.<br>**Out:** `{"grounded": true, "faithfulness": 1.0}`. |

---

## Where AI Models Are NOT Used (Phase 1B, 3A & 4 — Deterministic Layer)

Unit-price normalization (`$/kg`, `$/L`, `$/unit` with Python `Decimal`), price history, spike/anomaly detection (`flag_price_spike`), optimal basket calculation (`compute_basket_split`), and replenishment cadence modeling run **100% in Python and SQL**. An LLM is never used for arithmetic or deterministic business rules.
