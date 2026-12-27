# Change: Phase 3B — TypeScript Strands Agent CLI & Guardrails

## Why

Phase 3A exposed deterministic pricing analytics (`price-history`, `basket-split`, `price-spike`) and hybrid RAG evidence search (`evidence/search`) through a FastAPI REST bridge (`services/ingestion/src/market_ops_ingestion/api/app.py`). However, the system still lacks an agentic orchestration layer to interpret natural-language household shopping questions, invoke bounded tools, enforce context budgets, isolate untrusted receipt/promo text from instructions, and gate state-mutating actions behind Human-in-the-Loop (HITL) confirmation.

## What Changes

- Initialize `services/agent/` as a TypeScript (Node.js 20+) package powered by the Strands Agents SDK (`@strands-agents/sdk`), `zod`, `vitest`, and `eslint`.
- Implement a typed `BridgeClient` to call the Phase 3A FastAPI endpoints with configurable timeouts, bounded retries on transient failures, and structured error mapping.
- Implement four bounded, `.strict()` Zod-validated tools backed by the FastAPI bridge:
  - `search_price_evidence` -> `POST /v1/evidence/search`
  - `get_price_history` -> `POST /v1/analytics/price-history`
  - `compute_basket_split` -> `POST /v1/analytics/basket-split`
  - `flag_price_spike` -> `POST /v1/analytics/price-spike`
- Add a fifth HITL-gated confirmation tool (`confirm_basket_plan`) that cannot execute without explicit user approval in the CLI.
- Enforce deterministic context/row budgets and untrusted-data framing on tool outputs so raw database rows or prompt-injection payloads inside retrieved receipt/promo text never bypass agent guardrails.
- Add a versioned system prompt (`v1`) with strict deterministic-boundary rules and an explicit "insufficient evidence" fallback when data is missing or the bridge is unavailable.
- Add structured audit logging hooks for tool invocations and HITL decisions, plus an interactive CLI entrypoint (`src/cli.ts`).
- Update `.github/workflows/ci.yml` to run TypeScript agent tests, linting, and typechecking alongside existing Python and OpenSpec checks.

## Capabilities

### New Capabilities

- `agent-harness`: Bounded Zod-validated Strands Agent tools, context/row budgets, versioned system prompt with prompt-injection defense, resilient bridge HTTP client, audit logging hooks, HITL confirmation gate, and interactive CLI.

### Modified Capabilities

- None.

## Non-Goals

- No direct PostgreSQL queries or arithmetic/unit-conversion logic in TypeScript (all deterministic math and database access remain in Python Phase 3A).
- No replenishment cadence detection, long-term preference persistence, or idempotent re-ingestion (deferred to Phase 4).
- No offline golden-dataset evaluation harness (deferred to Phase 5).

## Acceptance Criteria

1. All four Phase 3A-backed tools validate inputs with `.strict()` Zod schemas matching the FastAPI bridge contracts and reject unknown keys or out-of-range bounds locally.
2. Context/row budgets cap returned evidence items, history points, and snippet lengths deterministically, setting `truncated: true` when trimmed.
3. Retrieved `content` and `merchant` fields are isolated as untrusted data and cannot override system instructions.
4. Bridge timeouts and transient `5xx`/network errors trigger bounded retries and return structured `{ ok: false, error_code, message }` payloads so the agent falls back gracefully.
5. Audit hooks emit structured JSON records for every tool call and HITL decision, and `confirm_basket_plan` aborts safely unless explicitly approved.
6. `npm test`, `npm run lint`, `npm run typecheck` (in `services/agent/`), and `openspec validate --all --strict --no-interactive` pass with zero errors or warnings.
