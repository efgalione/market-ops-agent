# Design: Phase 3B — TypeScript Strands Agent CLI & Guardrails

## Architecture Overview

```text
User (CLI) ──▶ Strands Agent (services/agent/, TS)
                  ├── Versioned System Prompt (v1 + untrusted-data framing)
                  ├── Bounded Zod Tools:
                  │     ├── search_price_evidence  ──▶ POST /v1/evidence/search
                  │     ├── get_price_history      ──▶ POST /v1/analytics/price-history
                  │     ├── compute_basket_split   ──▶ POST /v1/analytics/basket-split
                  │     ├── flag_price_spike       ──▶ POST /v1/analytics/price-spike
                  │     └── confirm_basket_plan    ──▶ HITL Gate (explicit y/N)
                  ├── Context/Row Budget Compactors
                  └── Audit Hook (structured JSON log sink)
```

## Package Layout (`services/agent/`)

- `package.json`, `tsconfig.json`, `eslint.config.js`, `vitest.config.ts`
- `src/config.ts`: Environment-backed configuration (`AGENT_API_BASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `REQUEST_TIMEOUT_MS`, `MAX_RETRIES`, `CONTEXT_MAX_EVIDENCE_ITEMS`, `CONTEXT_MAX_HISTORY_POINTS`, `CONTEXT_MAX_SNIPPET_CHARS`).
- `src/prompts/system.ts`: Exports `PROMPT_VERSION = "v1"`, `SYSTEM_PROMPT_V1`, and `wrapUntrustedEvidence(text)`.
- `src/client/bridgeClient.ts`: Typed `fetch` client with `AbortSignal.timeout`, exponential backoff on transient network/`502`/`503`/`504` errors, and no-retry mapping for `400`/`404`/`422`.
- `src/tools/schemas.ts`: Strict `.strict()` Zod schemas mirroring `EvidenceQuery`, `PriceHistoryQuery`, `BasketSplitRequest`, `PriceSpikeQuery`, and `ConfirmBasketPlanInput`.
- `src/tools/budget.ts`: Pure deterministic compactors that cap returned items/points, truncate untrusted snippets, wrap untrusted text, and set `truncated: boolean`.
- `src/tools/index.ts`: Strands SDK `tool(...)` wrappers combining Zod validation, `BridgeClient` calls, budget compaction, audit logging, and HITL gating.
- `src/hooks/auditHook.ts`: Structured JSON audit logger with injectable sink (`AuditSink`) for deterministic testing.
- `src/hooks/hitlGate.ts`: Injectable HITL confirmation prompt (`HitlPrompter`) defaulting to `readline/promises` stdin/stdout confirmation.
- `src/agent.ts`: `createMarketOpsAgent(deps)` factory wiring the Strands `Agent` with Gemini model configuration and injectable dependencies.
- `src/cli.ts`: CLI supporting single-shot `--prompt "..."` and interactive REPL mode.

## Key Design Decisions

1. **Zero Arithmetic in TypeScript:** All unit-price normalization, median/min/max stats, basket optimization, and spike detection remain in the Python Phase 3A service. TypeScript only validates inputs, enforces budgets, and formats responses.
2. **Testability Without Live Network or LLM Calls:** `createMarketOpsAgent` accepts optional `bridgeClient`, `model`, `hitlPrompter`, and `auditSink` dependencies so Vitest suites run fast and deterministically in CI without PostgreSQL or `GEMINI_API_KEY`.
3. **Untrusted Data Isolation:** Retrieved `content` snippets are stripped of control characters, truncated to `CONTEXT_MAX_SNIPPET_CHARS`, and wrapped in `<untrusted_evidence>...</untrusted_evidence>` tags before reaching the model.
4. **HITL Safety:** Any state-mutating or commitment step (`confirm_basket_plan`) requires explicit `y`/`yes` input from the user; non-interactive or declined responses default to safe cancellation.
