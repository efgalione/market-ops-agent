# Proposal

## Why

The current initializer has 40 canonical items and 12 synthetic price observations. SIPC data is available through a price API and Uruguay's open-data catalog, making a real, provenance-preserving seed feasible.

## What Changes

- Target 50 distinct SIPC article/SKU variants mapped to the 30 validated product families in the catalog-seeding spec. Reuse an existing canonical item only when identity matches; otherwise add a distinct canonical item.
- Remove the 12 synthetic observations from the initializer and any initialized database. Import at most one actual store per article and target chain, plus that store's actual price-change events from up to 60 days of available source data; do not fill gaps or promise complete per-store daily history.
- Use Cambio Uruguay's Precios API for dated article/store prices, price-change events, and daily national aggregates; use the official CKAN catalog for product and establishment reference data. Both access paths derive from SIPC and are not independent price sources.
- Keep store observations and change events distinct from national aggregates, preserve source dates/freshness/provenance, and index matching Haystack documents without generative LLM calls. Preserve the existing 40 canonical items.
- Add explicit synthetic fixtures only to offline tests; never insert synthetic market prices into the database or RAG store.

## Capabilities

### New Capabilities

- `catalog-seeding`: Import and index a bounded, idempotent SIPC-backed basic-basket seed with source provenance and no fabricated market observations.

### Modified Capabilities

- `offline-evals`: Keep deterministic regression fixtures for pack-size pricing, basket savings, price spikes, and cadence dates clearly separate from source-backed market data.

## Impact

- Data sources: Cambio Uruguay Precios API and SIPC datasets via `catalogodatos.gub.uy`; the `precios.uy` app is a presentation client, not a separate price source.
- Data and indexing: bounded source ingestion, `price_observations`, `haystack_price_documents`, and provenance metadata.
- Regression coverage: strict offline fixtures and deterministic analytics evaluators; use existing `content_hash` and `PgvectorDocumentStore` patterns.
