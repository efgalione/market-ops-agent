# Phase 4 Technical Design

## Architecture & Separation of Concerns

Phase 4 preserves the strict three-layer separation:
1. **Deterministic & Persistence Layer (`db/init/`, `services/ingestion/.../analytics/`, `preferences/`):**
   - SHA-256 content hashing, PostgreSQL `UNIQUE` partial index deduplication, integer/Decimal purchase-interval math, and `household_preferences` CRUD.
2. **RAG & Ingestion Layer (`services/ingestion/.../pipelines/`):**
   - Deterministic `uuid5` document IDs derived from `content_hash` and `DuplicatePolicy.SKIP` so vector + lexical indexes stay synchronized with relational deduplication without redundant embedding calls.
3. **Agentic Layer (`services/agent/`):**
   - Bounded Zod-validated tools, context budgets, audit logging, and mandatory `hitlGate` confirmation before any preference mutation (`upsert` or `delete`).

## Database Schema Changes (`db/init/003_phase4_cadence_and_preferences.sql`)

```sql
ALTER TABLE price_observations
    ADD COLUMN IF NOT EXISTS content_hash CHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS idx_price_observations_content_hash
    ON price_observations (content_hash)
    WHERE content_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS household_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pref_key TEXT NOT NULL UNIQUE,
    pref_type TEXT NOT NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
    canonical_item_id UUID REFERENCES canonical_items(id) ON DELETE RESTRICT,
    pref_value JSONB NOT NULL,
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_household_prefs_key_format CHECK (pref_key ~ '^[a-z0-9_.:-]+$'),
    CONSTRAINT chk_household_prefs_type CHECK (
        pref_type IN (
            'preferred_merchant',
            'excluded_merchant',
            'brand_preference',
            'cadence_override',
            'budget_rule',
            'dietary_note'
        )
    ),
    CONSTRAINT chk_household_prefs_value_object CHECK (jsonb_typeof(pref_value) = 'object')
);
```

- Using a partial unique index `WHERE content_hash IS NOT NULL` preserves backward compatibility with existing Phase 1A seed rows (`content_hash IS NULL`).

## Idempotent Re-ingestion Design

1. **Canonical Content Hash (`compute_observation_content_hash`):**
   - Canonical JSON (`sort_keys=True`, `separators=(",", ":")`) over:
     - `merchant` (trimmed lowercase)
     - `channel`
     - `observed_at` (ISO-8601 UTC date/timestamp normalized)
     - `currency`
     - `total_price` (normalized Decimal string)
     - `quantity` (normalized Decimal string)
     - `unit`
     - `raw_item_name` (trimmed lowercase)
     - `line_index` (0-based line position on the source receipt/promo)
   - Hash with `hashlib.sha256(...).hexdigest()` (64 lowercase hex chars).
2. **Database Upsert/Skip (`save_observations`):**
   - Execute `INSERT INTO price_observations (...) VALUES (...) ON CONFLICT (content_hash) WHERE content_hash IS NOT NULL DO NOTHING RETURNING id`.
   - Only newly inserted observations are embedded and passed to `PgvectorDocumentStore.write_documents(..., policy=DuplicatePolicy.SKIP)` with `Document(id=str(uuid5(NAMESPACE_URL, content_hash)), ...)`.
   - `IngestionReport` records `persisted_count`, `skipped_duplicates`, and `indexed_documents`.

## Deterministic Cadence Detection Design

1. **Purchase Event Collapsing:**
   - Sort matching observations by `observed_at` ascending (UTC).
   - Collapse multiple observations of the same item on the same UTC calendar date into a single purchase event so split-pack lines on one receipt do not create artificial `0`-day intervals.
2. **Interval & Classification Math:**
   - Compute consecutive day deltas `d_i = (event_{i+1}.date() - event_i.date()).days` (positive integers).
   - If unique purchase events `< min_observations` (default `2`), return `classification="insufficient_data"` (unless `expected_cadence_days` or a `cadence_override` preference is provided, in which case `effective_cadence_days` falls back to that configured cadence while still reporting `observed_median_days=None`).
   - Otherwise, compute `observed_median_days` using exact `Decimal` median of the sorted day deltas, rounded to integer `effective_cadence_days` (unless overridden by `cadence_override` preference or explicit `expected_cadence_days`).
   - Deterministic classification thresholds on `effective_cadence_days`:
     - `<= 10` → `"weekly"`
     - `11..20` → `"biweekly"`
     - `21..40` → `"monthly"`
     - `> 40` → `"irregular"`
3. **Due Status:**
   - `next_expected_at = last_observed_at + timedelta(days=effective_cadence_days)`
   - `days_until_due = (next_expected_at.date() - as_of.date()).days`
   - `is_overdue = days_until_due < 0`
   - `is_due_soon = 0 <= days_until_due <= due_soon_window_days` (default `3`)

## Agentic HITL & Preference Memory Flow

- **Read path:** `get_replenishment_cadence` and `get_household_preferences` call FastAPI `/v1/analytics/cadence` and `/v1/preferences` with strict Zod validation, `AuditLogger` telemetry, and `ContextBudgetLimits` truncation.
- **Write/Delete path:** `update_household_preference` validates the Zod payload (`action: "upsert" | "delete"`, `pref_key`, `pref_type`, `pref_value`, `notes`), constructs a human-readable summary, and invokes `deps.hitlPrompter` (`hitlGate`). Only when approved does it call `POST /v1/preferences` or `DELETE /v1/preferences/{pref_key}`; rejection returns `{ approved: false, status: "cancelled" }` without mutating state.
