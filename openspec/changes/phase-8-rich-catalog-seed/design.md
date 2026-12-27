# Design

## Context

The initializer has 40 canonical items and 12 synthetic observations. `content_hash` has a partial unique index, and Haystack indexing uses 768-dimensional embeddings. The API exposes 213 article IDs; 30 validated product families cover 82 article IDs. Six detail checks returned 98 daily national aggregate points (2026-09-07–2026-12-27). Store rows are current declarations and per-store change-event coverage varies by article, so complete 60-day daily store histories are not guaranteed. CKAN product lookup took 0.58 s; its full 2026 prices dataset is about 1.53 GB and has no server-side datastore query. Both price access paths derive from SIPC.

## Goals / Non-Goals

**Goals:**
- Import 50 source article/SKU variants mapped to the 30 validated product families, with searchable evidence and auditable provenance.
- Preserve one representative current store declaration per mapped article and available target chain, and actual price-change events for those selected stores, separate from daily national aggregates and their coverage gaps.
- Retain deterministic offline regression coverage without treating its synthetic fixtures as market data.

**Non-Goals:**
- Guaranteeing full 60-day per-store coverage, all eight originally requested merchants, or a minimum observation-row count.
- Downloading the full CKAN prices file, scraping merchant sites, or generating substitute market prices.
- Inferring household purchase cadence from market price observations.

## Decisions

- Use the Cambio Uruguay Precios API for article/store rows, change events, and daily national aggregates. Use CKAN `datastore_search` for product and establishment dictionaries. Treat `precios.uy/preciosgub/` as the SIPC user interface, not a third independent data provider.
- Use the 30 product families listed in the catalog-seeding spec; choose 50 distinct article IDs from their validated SIPC articles. Map brands and pack sizes to one canonical only when the product type is equivalent; preserve meaningful differences and never guess.
- For each article and target chain (Ta-Ta, Disco, Géant, Tienda Inglesa, Devoto, Farmashop, Feria Vecinal, Macro Mercado), select at most one actual establishment. Rank fresh/ok rows first, then newest source date, then lowest numeric establishment ID. Import only that establishment's actual change events in the cutoff window; report missing chain coverage without filling it.
- Capture the 50 selected API details, available price-change events, and reviewed product-to-canonical mappings in a versioned snapshot. About 78 KB per detail response estimates 3.9 MB before metadata; verify the actual snapshot stays under 10 MB. Do not include the 1.53 GB CKAN prices dataset.
- Set a cutoff up to 60 days and ingest only source dates/events actually available. Treat store declarations, per-store change events, and national daily aggregates as separate evidence types; never create daily store prices from gaps.
- Remove exactly the 12 synthetic baseline observations from `db/init/002_seed.sql` and any initialized database, preserving all 40 canonical items and unrelated/source-backed observations. Preserve source IDs, dates, quality, and URLs; use exact `Decimal` parsing and the existing partial unique hash index.
- Build separate documents for store declarations, price-change events, and national aggregates. Use the existing embedding-only adapter; fail visibly on network or schema errors, with bounded timeouts and no LLM extraction.
- Keep the four evaluation cases as explicitly tagged synthetic offline fixtures. Their expected Decimal bounds, median, and cadence date test deterministic analytics but never enter the seed database or vector store.

## Risks / Trade-offs

- **API coverage varies by product and merchant** → report the matched basket, row counts, and actual date coverage; never pad results to a target.
- **CKAN prices dataset is too large for selective download** → use its queryable reference tables; do not scan or download the full dataset for this phase.
- **Source freshness or response schema changes** → validate source fields, retain quality metadata, apply request deadlines, and fail explicitly rather than guessing.
- **Embedding provider changes** → keep source text, metadata, and document identity tied to imported records; record the configured model and dimension.

## Migration Plan

Run after the existing schema. Remove only the 12 identified synthetic observations, retain all 40 canonical items, then import the bounded source snapshot and verify provenance, quality flags, and document counts. Rerun against the same snapshot to verify idempotency. Roll back only rows/documents identified as imported from this phase.
