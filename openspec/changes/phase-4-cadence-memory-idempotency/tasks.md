# Phase 4 Tasks: Replenishment Cadence Detection, Preference Memory, and Idempotent Re-ingestion

## 1. Database Schema & Migration
- [ ] 1.1 Add `db/init/003_phase4_cadence_and_preferences.sql` adding `content_hash CHAR(64)` + unique partial index on `price_observations` and creating `household_preferences` with strict `CHECK` constraints and `ON DELETE RESTRICT` foreign keys.
- [ ] 1.2 Verify schema applies cleanly on a fresh PostgreSQL/`pgvector` container and preserves Phase 1A seed data compatibility.

## 2. Idempotent Re-ingestion (`services/ingestion`)
- [ ] 2.1 Implement deterministic `compute_observation_content_hash` and `uuid5` document ID derivation in `services/ingestion/src/market_ops_ingestion/pipelines/`.
- [ ] 2.2 Update `PsycopgObservationRepository.save_observations` to insert with `ON CONFLICT (content_hash) WHERE content_hash IS NOT NULL DO NOTHING` and return only newly persisted observation IDs.
- [ ] 2.3 Update `IngestionPipeline` and `IngestionReport` to skip redundant embeddings for duplicate observations, use `DuplicatePolicy.SKIP`, and report `skipped_duplicates`.
- [ ] 2.4 Add unit tests covering deterministic hashing, duplicate receipt re-ingestion, and zero redundant embedding calls.

## 3. Deterministic Replenishment Cadence (`services/ingestion`)
- [ ] 3.1 Add `CadenceQuery`, `CadenceClassification`, and `CadenceResult` strict Pydantic models (`extra="forbid"`, `frozen=True`).
- [ ] 3.2 Implement `detect_replenishment_cadence` in `analytics/engine.py` (same-day event collapsing, integer/`Decimal` median intervals, `weekly`/`biweekly`/`monthly`/`irregular`/`insufficient_data` classification, `next_expected_at`, `is_due_soon`, `is_overdue`, and override precedence).
- [ ] 3.3 Add unit tests covering weekly, biweekly, monthly, irregular, same-day purchases, insufficient data, and override cases.

## 4. Preference Memory & FastAPI Endpoints (`services/ingestion`)
- [ ] 4.1 Create `market_ops_ingestion/preferences/` with strict Pydantic models (`HouseholdPreference`, `PreferenceUpsertRequest`, `PreferenceQuery`, `PreferenceListResult`) and `PsycopgPreferenceRepository` (`list_preferences`, `upsert_preference`, `delete_preference`).
- [ ] 4.2 Expose `POST /v1/analytics/cadence`, `GET /v1/preferences`, `POST /v1/preferences`, and `DELETE /v1/preferences/{pref_key}` in `api/app.py` with deterministic error mapping (`400`/`404`/`422`/`503`).
- [ ] 4.3 Add unit and FastAPI `TestClient` tests for preference CRUD and cadence endpoints.

## 5. Strands Agent Tools & HITL (`services/agent`)
- [ ] 5.1 Add Zod schemas and budget compaction for `get_replenishment_cadence`, `get_household_preferences`, and `update_household_preference` in `services/agent/src/tools/`.
- [ ] 5.2 Wire `update_household_preference` through `hitlGate` and `auditLogger` so no preference mutation occurs without explicit approval.
- [ ] 5.3 Update `services/agent/src/prompts/system.ts` with cadence and preference memory guidance.
- [ ] 5.4 Add Vitest unit tests (≥ 90% coverage) and Playwright E2E coverage for cadence and HITL-gated preference updates.

## 6. Verification & CI Gates
- [ ] 6.1 Run `uv run pytest -v --cov`, `uv run ruff check .`, `uv run ruff format --check .`, and `uv build` in `services/ingestion/`.
- [ ] 6.2 Run `npm run test:coverage`, `npm run lint`, `npm run typecheck`, `npm run build`, and `npm run test:e2e` in `services/agent/`.
- [ ] 6.3 Run `openspec validate --all --strict --no-interactive` with zero warnings.
