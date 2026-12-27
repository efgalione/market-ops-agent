# Phase 4: Replenishment Cadence, Preference Memory & Idempotent Re-ingestion Guide

This guide documents the Phase 4 capabilities across PostgreSQL (`db/init/003_phase4_cadence_and_preferences.sql`), the Python service (`services/ingestion`), and the TypeScript Strands Agent (`services/agent`).

---

## 1. Idempotent Re-ingestion (`content_hash` + `uuid5`)

Re-ingesting the same receipt or promo no longer creates duplicate `price_observations` rows or duplicate Haystack vector documents:

1. `compute_observation_content_hash` hashes canonicalized `(merchant, channel, observed_at, currency, total_price, quantity, unit, raw_item_name, line_index)` into a 64-char SHA-256 hex digest.
2. `PostgresObservationRepository.save_observations` inserts with `ON CONFLICT (content_hash) WHERE content_hash IS NOT NULL DO NOTHING RETURNING id`.
3. `IngestionPipeline` filters out already-persisted observations before calling the embedder, derives deterministic `uuid5(NAMESPACE_URL, content_hash)` document IDs, writes to `PgvectorDocumentStore` with `DuplicatePolicy.SKIP`, and reports `skipped_duplicates` on `IngestionReport`.

---

## 2. Deterministic Replenishment Cadence (`detect_replenishment_cadence`)

`POST /v1/analytics/cadence` (and Strands tool `get_replenishment_cadence`) computes purchase intervals without LLM arithmetic:

- **Same-day event collapsing:** Multiple observations on the same UTC calendar date collapse into one purchase event so multi-pack lines do not produce `0`-day deltas.
- **Classification thresholds** (on `effective_cadence_days`):
  - `<= 10` days → `weekly`
  - `11..20` days → `biweekly`
  - `21..40` days → `monthly`
  - `> 40` days → `irregular`
  - `< min_observations` (without override/catalog default) → `insufficient_data`
- **Due status:** Computes `next_expected_at`, `days_until_due`, `is_due_soon` (`0 <= days_until_due <= due_soon_window_days`), and `is_overdue` (`days_until_due < 0`).

---

## 3. Household Preference Memory & HITL Gate

Persistent household preferences are stored in `household_preferences` with strict `CHECK` constraints (`pref_key ~ '^[a-z0-9_.:-]+$'`, `pref_type` enum, JSON object `pref_value`, and `ON DELETE RESTRICT` foreign keys):

| Endpoint | Strands Tool | HITL Required |
| --- | --- | --- |
| `GET /v1/preferences` | `get_household_preferences` | No (bounded read + untrusted-note framing) |
| `POST /v1/preferences` | `update_household_preference` (`action="upsert"`) | **Yes** (`hitlGate`) |
| `DELETE /v1/preferences/{pref_key}` | `update_household_preference` (`action="delete"`) | **Yes** (`hitlGate`) |

---

## 4. Local Smoke Verification

```bash
cd services/ingestion
uv run python examples/phase4_smoke.py
```
