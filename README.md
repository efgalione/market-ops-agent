# 🛒 Market Ops Agent 🧠

A **Household Grocery & Pharmacy Price Intelligence Agent** that helps you compare real unit prices (`$/kg`, `$/L`, `$/unit`) across supermarkets, pharmacies, and local markets (*ferias*), track price spikes, and split your shopping list to save money.

- **RAG & Deterministic Core (`Haystack` + Python + PostgreSQL/`pgvector`):** Extracts prices from messy receipts/promos, retrieves evidence with hybrid search, and normalizes unit prices with exact `Decimal` math.
- **Agent (`Strands Agents` - TypeScript):** Answers questions using bounded tools, explains price history, and recommends an optimized shopping basket split with Human-in-the-Loop (HITL) checks.

Categories tracked: Drogueria & Cleaning, Pantry & Dry Food, Produce & Farmers Market, Household Hygiene, Personal Care, Meat & Poultry, and Frozen Foods.

## 🚀 Live Demo

[https://market-ops-agent.up.railway.app/](https://market-ops-agent.up.railway.app/) — Deployed on **Railway**.

https://github.com/user-attachments/assets/0dafae2b-8550-40c3-80a5-21a66a134d25

> **Notice:** This public demo runs on the **Gemini API free tier** with shared rate limits and quota, and exposes unauthenticated demo endpoints. Please use it responsibly and with caution—avoid automated load, excessive requests, or submitting private or sensitive data.

## ⚡ Quick Start

Open four terminals at the project root and run one command block in each:

**Terminal 1 — PostgreSQL + `pgvector`:**

```bash
docker compose up -d
```

**Terminal 2 — Python ingestion and API:**

```bash
cd services/ingestion
uv sync
uv run uvicorn market_ops_ingestion.api.app:app --reload
```

**Terminal 3 — Agent HTTP server:**

```bash
cd services/agent
npm ci
npm run dev:serve
```

**Terminal 4 — Web UI:**

```bash
cd services/web
npm ci
npm run dev
```

Open **http://127.0.0.1:5173**.
See [`db/README.md`](db/README.md) for database connection details, seed verification queries, and volume reset instructions.

## 🛠️ Tech Stack

- **Python 3.11+:** `uv` / `poetry`, `pydantic`, `pytest`, `ruff`, Haystack (`pgvector-haystack`), FastAPI
- **TypeScript (Node.js 20+):** Strands Agents SDK, `zod`, `vitest`, `eslint`
- **Database & Infra:** Docker Compose with `pgvector/pgvector` (PostgreSQL + `pgvector`)

## 📁 Repository Structure

```text
market-ops-agent/
├── .agents/skills/
│   └── agent-rag-openspec/   # Reusable Agent + Hybrid RAG OpenSpec workflow skill
├── docs/                     # Technical architecture, AI model map, and workflow docs
├── openspec/                 # Phase specifications, proposals, and acceptance criteria
├── services/
│   ├── ingestion/            # Python: pricing, pipelines, retrieval, analytics, FastAPI bridge, smoke examples
│   ├── agent/                # TypeScript: Strands agent CLI & HTTP server, Zod tools, budgets, audit hooks, HITL
│   └── web/                  # React + TypeScript + Tailwind CSS UI/UX (Ingest, Evidence, Basket Split, HITL)
├── db/                       # SQL schemas, migrations, and seed data
├── evals/                    # Golden dataset, offline evaluation harness, and JSONL tracing
└── initial_prompt.md         # Project kickoff prompt and roadmap
```

## 🛣️ Incremental Roadmap

- [x] **Phase 1A:** Docker + PostgreSQL/`pgvector` setup, relational schema (`categories`, `canonical_items`, `price_observations`), and seed data.
- [x] **Phase 1B:** Python project setup, deterministic `Decimal` unit-price normalizer, and unit tests.
- [x] **Phase 2A:** Haystack ingestion pipeline, `PgvectorDocumentStore`, strict structured extraction, HNSW indexing, and entity deduplication.
- [x] **Phase 2B:** Metadata filtering and hybrid retrieval (dense + lexical `tsvector`/BM25 + RRF/reranking).
- [x] **Phase 3A:** Python deterministic analytics engine (`get_price_history`, `compute_basket_split`, `flag_price_spike`) + FastAPI REST bridge.
- [x] **Phase 3B:** TypeScript Strands Agent CLI with bounded Zod tools, context budgets, audit hooks, and HITL gates.
- [x] **Phase 4:** Replenishment cadence detection, preference memory, and idempotent re-ingestion.
- [x] **Phase 5:** Offline evaluation harness (`evals/` golden dataset), groundedness checks, deterministic math assertions, and tracing.
- [x] **Phase 6:** React + Tailwind CSS User UI/UX (`services/web/`) for receipt/promo ingestion, unit-price search & history views, basket split visualization, and HITL confirmation flows.

Each phase follows an atomic OpenSpec PR cycle:

1. **Propose:** Create `openspec/changes/<name>/` (`proposal.md`, `specs/`, `design.md`, and `tasks.md`).
2. **Audit & approve:** Review and amend the OpenSpec proposal before writing implementation code.
3. **Implement & verify:** Implement the phase and pass all CI checks (`uv run pytest -v` with 90% coverage, `uv run ruff check .`, `uv run ruff format --check .`, `npm test` with 90% coverage, `npm run build`, Playwright E2E, and `openspec validate --all --strict --no-interactive` with zero warnings — enforced by [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).
4. **Optional 3rd commit:** Add a manual smoke test under `examples/` (with user approval).
5. **Optional 4th commit:** Add technical documentation under `docs/` (with user approval).
6. **Targeted fixes (`fix(phase-X)` / `ci(phase-X)`):** Address review, test, CI, or eval feedback if needed.
7. **Merge PR to `main`:** Land the atomic phase PR.
8. **Separate archive PR:** Branch `chore/archive-phase-X` from `main`, run `openspec archive <name> --yes` to sync delta specs into `openspec/specs/` and move the change to `openspec/changes/archive/`.

## 📚 Technical Documentation

- [Phase 1 Database Foundation & Deterministic Pricing Guide](docs/phase-1-foundation-and-pricing-guide.md) — PostgreSQL/`pgvector` schema, seed data, and exact `Decimal` unit-price normalization.
- [System Architecture & AI Patterns](docs/architecture.md) — Layered architecture, Mermaid diagrams, AI engineering patterns, and SDK matrix.
- [Phase 2A RAG, Architecture & Flow Diagrams](docs/rag-ingestion-diagrams.md) — ER model, protocol-adapter architecture, and ingestion execution sequence.
- [Phase 2B Hybrid Retrieval Guide](docs/hybrid-retrieval-guide.md) — Dense + BM25 + RRF retrieval flow and local smoke checks.
- [Phase 3A Analytics & FastAPI Bridge Guide](docs/analytics-api-guide.md) — Deterministic analytics flows, AI patterns, Uvicorn/Postman usage, and SQL verification.
- [Phase 3B Strands Agent CLI Guide](docs/strands-agent-cli-guide.md) — TypeScript Strands Agent CLI, Zod tool guardrails, context budgets, audit hooks, and HITL gate.
- [Phase 4 Cadence, Preference Memory & Idempotency Guide](docs/cadence-and-preference-memory-guide.md) — SHA-256 `content_hash` deduplication, deterministic cadence math, and HITL-gated preference memory.
- [Offline Evals & Tracing Guide](docs/offline-evals-and-tracing-guide.md) — 34-case golden dataset, deterministic math/RAG regression gates, and `X-Trace-Id` correlation.
- [Phase 6 React + Tailwind CSS Web UI Guide](docs/web-ui-guide.md) — Vite + React + Tailwind CSS views, Vite proxy setup, `POST /v1/ingest`, and async browser HITL flow.
- [Phase 8 SIPC Catalog Seed Guide](docs/sipc-catalog-seed-guide.md) — bounded source capture, representative-store selection, provenance, and repeatable PostgreSQL/pgvector import.
- [Railway Deployment Guide](docs/railway-deployment-guide.md) — public-demo exposure warning, managed PostgreSQL/pgvector bootstrap, private service wiring, CI/CD setup, verification, and rollback.
- [AI Models, Patterns & System Flow](docs/ai-models-and-patterns.md) — Where each Gemini model is used, input/output contracts, real examples, and the deterministic boundary.
- [Development Workflow (OpenSpec & Atomic PRs)](docs/development-workflow.md) — Branching, commit discipline, and OpenSpec PR gates.
- [Database Setup & Verification](db/README.md) — Local PostgreSQL + `pgvector` commands and checks.
- [Workspace Skill: `agent-rag-openspec`](.agents/skills/agent-rag-openspec/SKILL.md) — Reusable workflow skill for coding agents.

## ✨ Credits

Core phases 1–6 were implemented at no cost using **Antigravity + VS Code** on Google's **free-tier quota** (with limited quota that required plenty of patience waiting between runs):

- **Model:** Gemini Hydrogen (thinking effort: medium)
- **Permissions:** Auto

Following core phases 1–6, I'm implementing the next enhancement phases at no cost using **GitHub Copilot + VS Code** on GitHub's **free-tier quota**:

- **Model:** GitHub Copilot model selected in VS Code.
- **Permissions:** Auto

## 👨‍💻 Author

Created by [Esteban Fernandez Galione](https://www.linkedin.com/in/efgalione/) · [GitHub repository](https://github.com/efgalione/market-ops-agent/)
