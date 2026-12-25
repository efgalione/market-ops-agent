# Database Setup & Verification (`db/`)

This directory holds the PostgreSQL + `pgvector` initialization scripts for Phase 1A.

## Quick Start

1. Copy `.env.example` to `.env` (optional; defaults are configured in `docker-compose.yml`):
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL + `pgvector`:
   ```bash
   docker compose up -d
   ```
3. Check container health:
   ```bash
   docker compose ps
   ```

## Connect with `psql` or SQL Clients

- **Host:** `localhost`
- **Port:** `5432` (or `POSTGRES_PORT` from `.env`)
- **Database:** `market_ops`
- **User / Password:** `market_ops` / `market_ops_dev_password`

```bash
docker compose exec postgres psql -U market_ops -d market_ops
```

## Verify Extension, Schema & Seed Data

```sql
SELECT extversion FROM pg_extension WHERE extname = 'vector';
SELECT count(*) AS categories_count FROM categories;
SELECT count(*) AS items_count FROM canonical_items;
SELECT count(*) AS observations_count FROM price_observations;
```

## Reset Local Database Volume

To wipe all data and re-run `db/init/*.sql` from scratch:

```bash
docker compose down -v
docker compose up -d
```
