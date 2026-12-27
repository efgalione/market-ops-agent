# Phase 4: Replenishment Cadence Detection, Preference Memory, and Idempotent Re-ingestion

## Why

The Market Ops Agent can now ingest receipts/promos (Phase 2A), search price evidence via hybrid RAG (Phase 2B), run deterministic price-history/basket-split/spike analytics over FastAPI (Phase 3A), and orchestrate bounded Strands Agent tools with HITL confirmation (Phase 3B). Three gaps remain before the system can act as a reliable recurring household assistant:

1. **Duplicate observations on re-ingestion:** `services/ingestion` currently generates a fresh `uuid4()` per extracted line item and writes to `PgvectorDocumentStore` with `DuplicatePolicy.NONE`. Re-ingesting the same receipt or promo creates duplicate rows in `price_observations` and duplicate vector documents, skewing price medians and purchase frequencies.
2. **No replenishment cadence detection:** `canonical_items.expected_cadence_days` exists in `db/init/001_schema.sql` as a static column, but there is no deterministic purchase-interval model to infer observed replenishment cadence (`weekly`, `biweekly`, `monthly`, `irregular`), compute `next_expected_at`, or flag items as `due_soon` / `overdue`.
3. **No persistent household preference memory:** The agent has no durable store for household preferences (preferred/excluded merchants, brand preferences, cadence overrides, budget rules, dietary notes) and no HITL-gated workflow to read, upsert, or delete preferences across sessions.

## What Changes

- **Idempotent Re-ingestion (`db-foundation`, `ingestion-pipeline`):**
  - Add `content_hash CHAR(64)` with a unique partial index (`WHERE content_hash IS NOT NULL`) to `price_observations`.
  - Compute deterministic SHA-256 `content_hash` values per extracted line item and deterministic `uuid5` document IDs for `PgvectorDocumentStore` with `DuplicatePolicy.SKIP`.
  - Extend `IngestionReport` with `skipped_duplicates` so re-ingesting identical receipts is a clean, auditable no-op.
- **Deterministic Replenishment Cadence Detection (`deterministic-analytics`):**
  - Add `detect_replenishment_cadence` in `services/ingestion` using exact integer/Decimal interval math over `price_observations` (collapsing same-day purchase events, classifying `weekly` / `biweekly` / `monthly` / `irregular` / `insufficient_data`, and computing `next_expected_at`, `days_until_due`, `is_due_soon`, and `is_overdue`).
- **Persistent Preference Memory (`preference-memory`):**
  - Add `household_preferences` PostgreSQL table with strict `CHECK` constraints (`pref_key`, `pref_type`, `pref_value` JSONB, `ON DELETE RESTRICT` foreign keys to `categories` / `canonical_items`).
  - Add strict Pydantic contracts (`extra="forbid"`, `frozen=True`) and repository CRUD (`list_preferences`, `upsert_preference`, `delete_preference`).
- **FastAPI Bridge & Strands Agent Tools (`api-bridge`, `agent-harness`):**
  - Expose `POST /v1/analytics/cadence`, `GET /v1/preferences`, `POST /v1/preferences`, and `DELETE /v1/preferences/{pref_key}`.
  - Add bounded Zod-validated tools `get_replenishment_cadence`, `get_household_preferences`, and `update_household_preference` (the mutating tool **must** pass through `hitlGate` before calling the bridge).

## Non-Goals

- No LLM-computed date or interval arithmetic (all cadence math is deterministic Python/SQL).
- No unconfirmed preference mutations (every write/delete requires explicit HITL approval).
- No multi-tenant user authentication (single-household scope).
- No offline golden evaluation harness (Phase 5) or React UI (Phase 6).

## Capabilities

### New Capabilities
- `preference-memory`: Persistent household preference storage, strict Pydantic contracts, and bounded repository CRUD.

### Modified Capabilities
- `ingestion-pipeline`: Deterministic `content_hash` generation, DB deduplication (`ON CONFLICT DO NOTHING`), `DuplicatePolicy.SKIP` vector indexing, and duplicate reporting.
- `deterministic-analytics`: Deterministic purchase-interval modeling and replenishment cadence detection (`detect_replenishment_cadence`).
- `api-bridge`: Cadence analytics endpoint and preference memory CRUD endpoints.
- `agent-harness`: Bounded Zod tools for cadence and preference memory, HITL gating for preference mutations, and system prompt updates.
