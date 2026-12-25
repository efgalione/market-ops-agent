# Phase 1A Proposal: Infra & Database Foundation

## Problem Statement
The Market Ops Agent requires a reproducible, containerized PostgreSQL + `pgvector` database foundation before any deterministic pricing engine, Haystack ingestion pipeline, or Strands agent tooling can be built. Without strict relational constraints (`CHECK` constraints on ISO 4217 currencies, canonical units, positive prices/quantities, and valid promotional windows) and time-series indexing at the storage layer, downstream arithmetic and RAG pipelines risk silent data corruption.

## Scope (In-Scope)
- `docker-compose.yml` running `pgvector/pgvector:pg16` with a named persistent volume, healthcheck, and exposed host port (`5432`, overridable via `.env`) for external SQL clients.
- `.env.example` and `.gitignore` for safe local environment configuration and clean repository hygiene.
- Ordered SQL initialization scripts in `db/init/`:
  - `001_schema.sql`: Enable the `vector` extension (`pgvector`), define `categories`, `canonical_items`, and `price_observations` with strict `CHECK` constraints, foreign keys (`ON DELETE RESTRICT`), and time-series/lookup indexes.
  - `002_seed.sql`: Idempotent seed data for 7 household categories, 40 recurring household items, and initial multi-merchant/multi-channel `price_observations`.
- `db/README.md`: Documentation for starting the container, connecting via `psql` or SQL clients, verifying constraints, and resetting the volume.

## Non-Goals (Out of Scope)
- Python `uv`/Pydantic project setup or deterministic unit-price normalization logic (Phase 1B).
- Haystack `PgvectorDocumentStore` tables, HNSW vector indexes, or `tsvector` lexical columns for unstructured receipts/promos (Phase 2A/2B).
- Replenishment cadence modeling or household preference memory tables (Phase 4).
- Application-level ORM or migration framework (e.g., Alembic); plain ordered SQL scripts in `db/init/` are used for Phase 1A.

## Acceptance Criteria
1. `docker compose up -d` starts `postgres` (`pgvector/pgvector:pg16`) and passes its `pg_isready` healthcheck.
2. `SELECT extversion FROM pg_extension WHERE extname = 'vector';` returns an active `pgvector` version.
3. Host SQL clients can connect on `localhost:${POSTGRES_PORT:-5432}`.
4. `categories` contains 7 core categories (`drogueria`, `alimento`, `feria`, `higiene`, `cuidado_personal`, `carnes`, `congelados`), `canonical_items` contains 40 recurring items, and `price_observations` contains initial multi-merchant observations.
5. Negative constraint checks fail with PostgreSQL `CHECK` violations for invalid ISO 4217 `currency`, non-positive `total_price` or `quantity`, unsupported `unit`/`channel`/`source_type`, and inverted `valid_to < valid_from`.
6. Data persists across `docker compose down && docker compose up -d`.
