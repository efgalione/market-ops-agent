# Phase 3B: TypeScript Strands Agent CLI & Guardrails

This guide covers the Phase 3B TypeScript orchestration layer in [`services/agent/`](../services/agent/), built with the **Strands Agents SDK** (`@strands-agents/sdk`) and **Zod**.

## Architecture & Guardrails

```text
User (CLI) ──▶ Strands Agent (services/agent/)
                  ├── Versioned System Prompt (v1)
                  ├── Bounded Zod Tools (.strict() schemas)
                  │     ├── search_price_evidence  ──▶ POST /v1/evidence/search
                  │     ├── get_price_history      ──▶ POST /v1/analytics/price-history
                  │     ├── compute_basket_split   ──▶ POST /v1/analytics/basket-split
                  │     ├── flag_price_spike       ──▶ POST /v1/analytics/price-spike
                  │     └── confirm_basket_plan    ──▶ HITL Gate (explicit y/N)
                  ├── Context & Row Budget Compactors
                  └── Structured JSON Audit Hook
```

Key design boundaries:

1. **Zero Arithmetic in TypeScript:** All unit-price normalization, median/min/max stats, basket optimization, and spike thresholds remain in the Python Phase 3A engine.
2. **Bounded `.strict()` Zod Tools:** Unknown fields and out-of-range parameters (`top_k > 20`, `limit > 200`, `items.length > 50`, invalid ISO 4217 currency) fail locally before any HTTP call.
3. **Context & Row Budgets:** `compactEvidenceResult` and `compactPriceHistoryResult` cap returned items/points and truncate untrusted snippets, setting `truncated: true` when trimmed.
4. **Prompt-Injection Defense:** Retrieved `content` and `merchant` fields are stripped of ASCII control characters, nested delimiter tags are redacted, and snippets are wrapped in `<untrusted_evidence>...</untrusted_evidence>`.
5. **Resilient Bridge Client:** `BridgeClient` applies `AbortSignal.timeout`, bounded retries on transient `502`/`503`/`504`/network errors, and maps `400`/`404`/`422`/`503` into non-throwing `{ ok: false, error_code, message }` payloads so the agent falls back cleanly.
6. **Audit Logging & HITL Gate:** Every tool invocation emits a structured JSON audit event, and `confirm_basket_plan` requires explicit `y`/`yes` confirmation from the user.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(required at runtime)* | Gemini API key for the OpenAI-compatible endpoint |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID |
| `AGENT_API_BASE_URL` | `http://127.0.0.1:8000` | Phase 3A FastAPI bridge URL |
| `REQUEST_TIMEOUT_MS` | `10000` | Per-request HTTP timeout (ms) |
| `MAX_RETRIES` | `2` | Bounded retries on transient bridge errors |
| `CONTEXT_MAX_EVIDENCE_ITEMS` | `5` | Max evidence items returned to the LLM |
| `CONTEXT_MAX_HISTORY_POINTS` | `15` | Max price history points returned to the LLM |
| `CONTEXT_MAX_SNIPPET_CHARS` | `240` | Max characters per untrusted evidence snippet |

## Running Locally

```bash
# 1. Start the Phase 3A FastAPI bridge in another terminal
cd services/ingestion
uv run uvicorn market_ops_ingestion.api.app:app --reload

# 2. Run unit tests, lint, and typecheck
cd services/agent
npm ci
npm test
npm run lint
npm run typecheck

# 3. Interactive CLI or single-prompt mode
export GEMINI_API_KEY="your-key"
npm run dev
npm run dev -- --prompt "Compare recent yerba mate prices across merchants"

# 4. Manual end-to-end smoke test
npm run smoke
```
