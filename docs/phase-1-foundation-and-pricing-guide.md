# Phase 1 — Database Foundation & Deterministic Pricing

Phase 1 establishes the persistent price-observation model and the exact unit-price calculations used by later ingestion and analytics phases. It consists of two parts:

- **Phase 1A — Database foundation:** PostgreSQL with `pgvector`, relational schema, constraints, indexes, and household seed data.
- **Phase 1B — Deterministic pricing core:** Strict price input/output contracts and unit conversion using Python `Decimal` arithmetic.

## Phase 1A: PostgreSQL and `pgvector`

Docker Compose runs PostgreSQL 16 with the `pgvector` extension and persistent storage. Initialization enables the vector extension, creates the relational schema, and loads seed data.

The schema defines three core tables:

| Table | Purpose |
| --- | --- |
| `categories` | Constrained category slugs and display names. |
| `canonical_items` | Canonical household items, their category, default unit, and optional expected replenishment cadence. |
| `price_observations` | Merchant, channel, timestamp, currency, total price, quantity, unit, and optional promotion validity window. |

Database constraints reject empty names, invalid currency codes or units, non-positive prices or quantities, invalid cadence values, and inverted validity windows. Foreign keys use `ON DELETE RESTRICT` to prevent deleting referenced categories or items. Indexes support item/merchant time-series lookups and category filtering.

The seed script idempotently supplies seven categories, 40 recurring items, and initial observations. For commands to start the database, inspect its health, connect with `psql`, and verify seed data, see the [Database Setup & Verification guide](../db/README.md).

## Phase 1B: Exact Unit-Price Normalization

The Python pricing module in `services/ingestion/src/market_ops_ingestion/pricing/` validates inputs with immutable Pydantic models before performing arithmetic. Inputs use finite positive `Decimal` values, an explicitly supported unit, and an uppercase three-letter currency code. Float and boolean monetary or quantity values are rejected to avoid imprecise calculations.

`normalize_unit_price` converts mass to kilograms, volume to liters, and count to units when pack size is known. Packs without a known pack size remain priced per pack. Calculations use `Decimal` throughout and round the unit price to four decimal places with `ROUND_HALF_UP`.

Examples:

| Observation | Normalized price |
| --- | --- |
| 500 g for 2,500 CLP | 5,000.0000 CLP/kg |
| 750 ml for 3.00 USD | 4.0000 USD/L |
| 2 packs of 6 for 12.00 USD | 1.0000 USD/unit |

Unit-price comparisons require matching currencies and canonical units. Cross-currency comparisons raise a currency mismatch error; incompatible dimensions or ambiguous pack conversions raise a unit compatibility error. Currency conversion is deliberately not inferred.

This is deterministic domain logic: an LLM is not responsible for unit conversion, rounding, or deciding whether two prices are comparable.

## Verification

From the repository root, start and inspect the database:

```bash
docker compose up -d
docker compose ps
```

Run the ingestion service tests for the pricing implementation:

```bash
cd services/ingestion
uv sync
uv run pytest -v
```

For the later receipt/promotion ingestion path that uses this pricing core, see the [Phase 2A RAG and ingestion diagrams](./rag-ingestion-diagrams.md).
