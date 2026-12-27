# Tasks: Phase 3B — TypeScript Strands Agent CLI & Guardrails

## 1. Package & Tooling Setup
- [x] 1.1 Initialize `services/agent/package.json`, `tsconfig.json`, `eslint.config.js`, and `vitest.config.ts` for Node.js 20+ TypeScript.
- [x] 1.2 Install `@strands-agents/sdk`, `zod`, and TypeScript/ESLint/Vitest dev dependencies.

## 2. Config, Bridge Client & Guardrails
- [x] 2.1 Implement `src/config.ts` with validated environment defaults for bridge URL, Gemini model, timeouts, retries, and context budgets.
- [x] 2.2 Implement `src/client/bridgeClient.ts` with `AbortSignal.timeout`, bounded retries on transient errors (`502`/`503`/`504`/network), and structured error mapping for `400`/`404`/`422`/`503`.
- [x] 2.3 Implement `src/prompts/system.ts` with `PROMPT_VERSION = "v1"`, deterministic-boundary rules, insufficient-evidence fallback rules, and untrusted-evidence framing.

## 3. Bounded Zod Tools, Audit Hooks & HITL
- [x] 3.1 Implement `src/tools/schemas.ts` with `.strict()` Zod schemas for all four Phase 3A bridge tools plus `confirm_basket_plan`.
- [x] 3.2 Implement `src/tools/budget.ts` for deterministic row/item capping and snippet truncation (`truncated: boolean`).
- [x] 3.3 Implement `src/hooks/auditHook.ts` and `src/hooks/hitlGate.ts` for structured JSON audit logging and explicit `y/yes` HITL confirmation.
- [x] 3.4 Implement `src/tools/index.ts` wiring Strands `tool(...)` definitions with Zod validation, bridge calls, budgets, audit hooks, and HITL gate.

## 4. Agent Factory, CLI & Tests
- [x] 4.1 Implement `src/agent.ts` (`createMarketOpsAgent`) and `src/cli.ts` (interactive + `--prompt` mode).
- [x] 4.2 Add Vitest unit tests under `services/agent/tests/` covering Zod validation, bridge retries/errors, context budget truncation, prompt-injection framing, audit hooks, and HITL approve/decline flows.
- [x] 4.3 Update `.github/workflows/ci.yml` to run `npm test`, `npm run lint`, and `npm run typecheck` in `services/agent/`.
- [x] 4.4 Run `npm test`, `npm run lint`, `npm run typecheck`, `uv run pytest -v`, `uv run ruff check .`, `uv run ruff format --check .`, and `openspec validate --all --strict --no-interactive` with zero warnings.
