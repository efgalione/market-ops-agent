# Phase 8: SIPC Catalog Seed Guide

## Scope and provenance

The Phase 8 seed maps 50 reviewed SIPC article IDs to 30 canonical product families. It captures up to 60 inclusive calendar days of source-reported data for Ta-Ta, Disco, Géant, Tienda Inglesa, Devoto, Farmashop, Feria Vecinal, and Macro Mercado. Coverage is uneven: the importer chooses at most one real establishment per article and target chain, prioritizing `fresh`/`ok`, then the newest source date, then the lowest establishment ID. It imports only that establishment's actual price-change events and reports missing article-chain pairs; it does not infer daily prices.

Prices, events, and national aggregates come from the Cambio Uruguay Precios API. Product and establishment dictionaries come from SIPC resources queried through the official CKAN datastore API. These are two access paths to SIPC, not independent market sources. The `precios.uy/preciosgub/` site is a presentation client. The full CKAN prices file is not downloaded.

The committed snapshot is `db/seeds/sipc/snapshot.json`, bounded to 10 MB. It contains the selected declarations, actual selected-store events, available daily national aggregates, and reference metadata. No price is generated or filled in. Current store declarations become `price_observations`; historical events use `sipc_price_events`; national aggregates are indexed as separate RAG evidence and never become merchant observations. Stale or suspect declarations keep their quality metadata and are excluded from current-offer analytics. Farmashop uses only API seed records; there is no merchant-site scraping. Feria Vecinal has no coverage in the committed sample.

## Capture, migrate, and import

Run from the repository root:

```bash
cd services/ingestion

# Bounded API/CKAN capture; review the resulting snapshot diff before committing it.
uv run python -m market_ops_ingestion.sipc_seed capture

# Apply the Phase 8 migration to the configured local database.
uv run --env-file ../../.env python -m market_ops_ingestion.sipc_seed migrate

# Import relational evidence and create/update stable-ID pgvector documents.
uv run --env-file ../../.env python -m market_ops_ingestion.sipc_seed import
```

Capture uses request deadlines and bounded concurrency. Import is network-independent with respect to SIPC: it reads the committed snapshot, requires `DATABASE_URL` and a configured Gemini embedding credential, performs no generative extraction, and fails visibly on invalid input, database errors, or embedding errors. Embedding batches are paced below the observed 100-inputs/minute free-tier limit. Existing documents with unchanged content, metadata, and embeddings are skipped, so an interrupted run can resume and an unchanged rerun does not consume embedding quota. The migration removes only the known synthetic baseline observations, preserving all 40 original canonical identities. The reported `indexed_documents` is a write count, not a count of newly created rows.

Verify counts and quality directly in PostgreSQL after import:

```sql
SELECT source_provider, count(*)
FROM price_observations
WHERE source_provider = 'cambio_uruguay_sipc'
GROUP BY source_provider;

SELECT source_provider, count(*)
FROM sipc_price_events
WHERE source_provider = 'cambio_uruguay_sipc'
GROUP BY source_provider;
```

Use source dates and freshness/verdict metadata when interpreting results. National aggregate documents are not current merchant offers and must not be used as store-level prices.
