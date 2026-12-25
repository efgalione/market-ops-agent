# db-foundation Specification

## Purpose

Provides the containerized PostgreSQL and pgvector database foundation, relational schema with strict CHECK constraints, and initial recurring household item seed data.

## Requirements

### Requirement: Containerized PostgreSQL with pgvector
`docker-compose.yml` MUST define a `postgres` service using `pgvector/pgvector:pg16` with persistent storage via a named Docker volume (`market_ops_pgdata`), host port `5432` exposed (overridable via `POSTGRES_PORT`), a `pg_isready` healthcheck, and `CREATE EXTENSION IF NOT EXISTS vector;` executed during initialization.

#### Scenario: Container starts healthy and exposes pgvector
- **WHEN** `docker compose up -d` is executed
- **THEN** the `postgres` container reaches `healthy` status, accepts connections on `localhost:${POSTGRES_PORT:-5432}`, and `SELECT extversion FROM pg_extension WHERE extname = 'vector';` returns an active extension version

#### Scenario: Data persists across container restarts
- **WHEN** `docker compose down` is followed by `docker compose up -d`
- **THEN** all previously seeded and inserted rows remain intact in `market_ops_pgdata`

### Requirement: Relational Schema with Strict CHECK Constraints
`db/init/001_schema.sql` MUST define `categories`, `canonical_items`, and `price_observations` with `ON DELETE RESTRICT` foreign keys, exact `NUMERIC` types for prices (`NUMERIC(12, 2)`) and quantities (`NUMERIC(12, 4)`), and database-level `CHECK` constraints.

#### Scenario: Schema tables and columns match strict definitions
- **WHEN** `db/init/001_schema.sql` initializes the database
- **THEN** the tables enforce these column types and constraints:
  - `categories`: `id SERIAL PRIMARY KEY`, `slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9_]+$')`, `display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - `canonical_items`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT`, `canonical_name TEXT NOT NULL UNIQUE CHECK (length(trim(canonical_name)) > 0)`, `default_unit TEXT NOT NULL CHECK (default_unit IN ('kg', 'g', 'l', 'ml', 'unit', 'pack'))`, `expected_cadence_days INTEGER CHECK (expected_cadence_days IS NULL OR expected_cadence_days > 0)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - `price_observations`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `canonical_item_id UUID NOT NULL REFERENCES canonical_items(id) ON DELETE RESTRICT`, `merchant TEXT NOT NULL CHECK (length(trim(merchant)) > 0)`, `channel TEXT NOT NULL DEFAULT 'in_store' CHECK (channel IN ('in_store', 'online', 'app', 'wholesale', 'fair'))`, `observed_at TIMESTAMPTZ NOT NULL`, `currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$')`, `total_price NUMERIC(12, 2) NOT NULL CHECK (total_price > 0)`, `quantity NUMERIC(12, 4) NOT NULL CHECK (quantity > 0)`, `unit TEXT NOT NULL CHECK (unit IN ('kg', 'g', 'l', 'ml', 'unit', 'pack'))`, `source_type TEXT NOT NULL DEFAULT 'seed' CHECK (source_type IN ('seed', 'receipt', 'catalog', 'promo', 'manual'))`, `valid_from TIMESTAMPTZ`, `valid_to TIMESTAMPTZ CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)`, `notes TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.

#### Scenario: Invalid ISO 4217 currency is rejected
- **WHEN** an insert into `price_observations` specifies `currency` as `'usd'`, `'US'`, or `'123'`
- **THEN** PostgreSQL rejects the insert with a `CHECK` constraint violation

#### Scenario: Non-positive price or quantity is rejected
- **WHEN** an insert into `price_observations` specifies `total_price <= 0` or `quantity <= 0`
- **THEN** PostgreSQL rejects the insert with a `CHECK` constraint violation

#### Scenario: Inverted promotional validity window is rejected
- **WHEN** an insert into `price_observations` specifies `valid_to < valid_from`
- **THEN** PostgreSQL rejects the insert with a `CHECK` constraint violation

#### Scenario: Unsupported unit or referenced parent deletion is rejected
- **WHEN** an insert specifies `unit = 'oz'` or a `DELETE` targets a referenced `category` or `canonical_item`
- **THEN** PostgreSQL rejects the operation via `CHECK` or `ON DELETE RESTRICT`

### Requirement: Time-Series and Lookup Indexing
`db/init/001_schema.sql` MUST create `idx_price_observations_item_time` on `price_observations (canonical_item_id, observed_at DESC)`, `idx_price_observations_merchant_time` on `price_observations (merchant, observed_at DESC)`, and `idx_canonical_items_category` on `canonical_items (category_id)`.

#### Scenario: Indexes exist after schema initialization
- **WHEN** `pg_indexes` is queried for `canonical_items` and `price_observations`
- **THEN** all three indexes are present

### Requirement: Idempotent Household Seed Data
`db/init/002_seed.sql` MUST idempotently seed the 7 core categories (`drogueria`, `alimento`, `feria`, `higiene`, `cuidado_personal`, `carnes`, `congelados`), 40 recurring household items across all 7 categories, and initial `price_observations` across at least 3 distinct merchants/channels.

#### Scenario: Seed counts match and re-execution is idempotent
- **WHEN** `002_seed.sql` is executed on initialization and re-executed a second time
- **THEN** `categories` has 7 rows, `canonical_items` has 40 rows, and no duplicate categories or canonical items are created
