# Tasks: Phase 1A Infra & Database Foundation

- [x] **1. Repository Config & Docker Compose**
  - Create `.gitignore` covering `.env`, Docker/DB local artifacts, Python (`__pycache__/`, `.venv/`, `.pytest_cache/`), and Node (`node_modules/`).
  - Create `.env.example` with `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_PORT`.
  - Create `docker-compose.yml` with `pgvector/pgvector:pg16`, persistent volume `market_ops_pgdata`, port mapping `${POSTGRES_PORT:-5432}:5432`, `./db/init:/docker-entrypoint-initdb.d:ro`, and `pg_isready` healthcheck.

- [x] **2. Relational Schema & Constraints (`db/init/001_schema.sql`)**
  - Enable `CREATE EXTENSION IF NOT EXISTS vector;`.
  - Create `categories`, `canonical_items`, and `price_observations` with all specified `CHECK` constraints and `ON DELETE RESTRICT` foreign keys.
  - Create `idx_price_observations_item_time`, `idx_price_observations_merchant_time`, and `idx_canonical_items_category`.

- [x] **3. Seed Data (`db/init/002_seed.sql`)**
  - Insert the 7 household categories (`drogueria`, `alimento`, `feria`, `higiene`, `cuidado_personal`, `carnes`, `congelados`) idempotently.
  - Insert 40 recurring household `canonical_items` across all 7 categories idempotently.
  - Insert initial `price_observations` across at least 3 distinct merchants/channels idempotently.

- [x] **4. Database Documentation (`db/README.md`)**
  - Document startup, `psql` connection, schema/seed verification commands, and clean volume reset.

- [ ] **5. Verification**
  - Run `docker compose up -d` and confirm healthy status.
  - Verify `vector` extension is active and row counts match (7 categories, 40 canonical items, initial price observations).
  - Run negative `CHECK` constraint tests (invalid currency, non-positive price/quantity, inverted `valid_to < valid_from`) and confirm each is rejected.
  - Verify persistence across `docker compose down && docker compose up -d`.
