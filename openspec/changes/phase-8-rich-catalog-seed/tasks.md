# Tasks

## 1. Source Mapping and Bounded Acquisition

- [x] 1.1 Encode reviewed mappings for the 30 validated product families and select 50 distinct SIPC article IDs; verify product identity and normalized units, excluding unresolved variants.
- [x] 1.2 Capture bounded Cambio API article details, CKAN references, aggregates, and the mapping manifest; select at most one deterministic establishment per article and target chain, and verify a snapshot under 10 MB.
- [x] 1.3 Set a cutoff of up to 60 days; retain only selected-establishment events and available aggregate dates without inferring daily store prices or filling gaps.

## 2. Relational Seed and Pgvector Indexing

- [x] 2.1 Remove exactly the 12 synthetic observations from `db/init/002_seed.sql` and initialized databases; preserve all 40 canonical items and unrelated/source-backed observations.
- [x] 2.2 Store source IDs, dates, freshness/verdict, and provenance with actual store declarations and change events using stable identities; test idempotency and row counts.
- [x] 2.3 Build separate documents for store evidence and national aggregates; verify aggregates never become merchant observations and stale/suspect rows are not current offers.
- [x] 2.4 Embed with the existing embedding-only adapter and index idempotently; test duplicate reruns and recovery after a vector-write interruption.
- [x] 2.5 Document sources, limits, mapping rules, and the bounded import command; verify the guide does not imply full CKAN prices-dataset download or independent SIPC sources.

## 3. Offline Golden Evaluations

- [x] 3.1 Extend strict golden-case expectations for savings bounds, baseline medians, and cadence dates; test exact Decimal validation and date assertions.
- [x] 3.2 Add four clearly tagged synthetic offline cases without changing existing cases; verify pack pricing, 15%–25% savings, 25%–40% spike evidence, cadence dates, and 34 unique cases.
- [x] 3.3 Update the offline-evals guide and run `cd evals && uv run python run_evals.py --mode offline`; verify all thresholds pass without network calls.

## 4. Integration Verification

- [x] 4.1 Import a bounded mapped source snapshot twice into PostgreSQL and `PgvectorDocumentStore`; verify provenance, actual coverage, no duplicate rows/documents, removal of all 12 placeholders, and preservation of canonical items.
- [x] 4.2 Run a bounded live smoke test against both source endpoints with request deadlines; verify successful responses or explicit errors without downloading the full prices dataset.
- [x] 4.3 Run `openspec validate --all --strict --no-interactive`; verify the change and all existing specs pass with no warnings.
