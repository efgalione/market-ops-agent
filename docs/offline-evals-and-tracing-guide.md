# Offline Evaluation Harness & End-to-End Tracing Guide

This guide covers the offline evaluation harness (`evals/`), the 34-case golden dataset, deterministic regression gates, and cross-service trace correlation.

## 1. Golden Dataset (`evals/datasets/golden_cases.json`)

The golden dataset contains **34 unique cases** validated by strict Pydantic schemas (`extra="forbid"` in `evals/src/market_ops_evals/models.py`) across five categories:

| Category | Count | What It Verifies | CI Gate |
| :--- | :---: | :--- | :---: |
| `unit_math` | 8 | Exact `Decimal` normalization (`$/kg`, `$/L`, `$/unit`), cross-dimension errors, ISO-4217 currency checks | `100%` |
| `analytics` | 10 | Basket optimization and savings bounds, exact pack-size unit-price comparison, spike median evidence, and cadence dates | `100%` |
| `retrieval` | 6 | `Recall@5`, `MRR`, metadata filtering (`category`, `merchant`), and temporal `valid_from`/`valid_to` boundaries | `Recall@5 >= 0.90`, `MRR >= 0.80`, `100%` temporal |
| `groundedness` | 6 | Deterministic verification of cited prices/dates against evidence docs + `expected_abstention` behavior | `100%` |
| `injection_defense` | 4 | Untrusted receipt text payloads cannot tamper with extracted values or bypass Pydantic schema validation | `100%` |

All numeric expectations are stored as strings in JSON and parsed via `Decimal` (floats and booleans are rejected).

The four `phase-8` cases are tagged `synthetic_fixture` and exist only as deterministic regression inputs. They cover pack-size price comparison, 15%–25% basket savings, a 25%–40% spike with exact baseline median, and the exact next replenishment date. These fixtures are not imported into PostgreSQL or pgvector.

## 2. Running the Evaluation Suite

### Offline Mode (CI Default)

```bash
cd evals
uv sync
uv run python run_evals.py --mode offline
```

Outputs:
- Machine-readable JSON report: `evals/reports/latest.json`
- Structured JSONL trace spans: `evals/reports/traces.jsonl`
- `NO_COLOR`-aware terminal summary (exits `0` only if all regression thresholds pass).

### Live / LLM-as-a-Judge Mode (`--judge` & `--mode live`)

When `GEMINI_API_KEY` is configured in `.env` (or environment):

```bash
cd evals
# Tier 2 LLM-as-a-Judge (Gemini groundedness) + live ReceiptExtractor (injection_defense)
uv run python run_evals.py --mode offline --judge

# Full live mode (requires FastAPI bridge running at --bridge-url + GEMINI_API_KEY)
uv run python run_evals.py --mode live --bridge-url http://127.0.0.1:8000
```

### Smoke Test

```bash
cd evals
HAYSTACK_TELEMETRY_ENABLED=False uv run python examples/evals_smoke.py
```

## 3. End-to-End Trace Correlation (`X-Trace-Id` & `TraceSpan`)

- **Python FastAPI Bridge (`services/ingestion/src/market_ops_ingestion/api/app.py`):**
  HTTP middleware reads the incoming `X-Trace-Id` header (or generates a UUIDv4), binds `request.state.trace_id`, and echoes `X-Trace-Id` on every HTTP response.
- **TypeScript Agent Harness (`services/agent/src/hooks/auditHook.ts`):**
  `AuditEvent` includes an optional `trace_id` field so tool calls and HITL decisions correlate with backend FastAPI spans.
- **Evals JSONL Spans (`evals/src/market_ops_evals/tracing.py`):**
  `TraceRecorder` records `TraceSpan` entries (`trace_id`, `span_id`, `parent_span_id`, `service`, `operation`, `status`, `duration_ms`, bounded `attributes`) without dumping raw database rows.
