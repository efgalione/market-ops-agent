# Design: Phase 1A Infra & Database Foundation

## Architectural Decisions
1. **PostgreSQL + pgvector via `pgvector/pgvector:pg16`:**
   - Uses the official `pgvector` image pinned to PostgreSQL 16 for deterministic local behavior and compatibility with `pgvector-haystack` in Phase 2A.
   - Mounts `./db/init:/docker-entrypoint-initdb.d:ro` so clean volumes automatically initialize schema and seed data on first startup.
2. **Exact Numeric Types (`NUMERIC` vs `FLOAT`):**
   - `total_price` uses `NUMERIC(12, 2)` and `quantity` uses `NUMERIC(12, 4)` to guarantee exact decimal representation without binary floating-point rounding errors.
   - Unit-price normalization (`$/kg`, `$/L`, `$/unit`) is intentionally **not** stored as a mutable column in Phase 1A; it will be computed deterministically in Python (`Decimal`) in Phase 1B.
3. **Database-Layer Guardrails (`CHECK` Constraints & `ON DELETE RESTRICT`):**
   - Enforcing ISO 4217 currency format (`^[A-Z]{3}$`), allowed units/channels/source types, positive amounts, and valid date ranges at the database level ensures bad data cannot enter even via manual SQL or future ingestion bugs.
   - `ON DELETE RESTRICT` prevents accidental cascading loss of historical price observations.
4. **Idempotent Seed Strategy:**
   - `categories` and `canonical_items` use `ON CONFLICT DO NOTHING` on their `UNIQUE` keys (`slug`, `canonical_name`).
   - Seed `price_observations` are inserted only when no `'seed'` observations exist for the target `(canonical_item_id, merchant, observed_at)` tuple, making `002_seed.sql` safe to re-run manually.
