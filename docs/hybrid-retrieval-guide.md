# Phase 2B: Metadata-Filtered Hybrid Retrieval Guide

This guide explains how the Phase 2B retrieval layer (`market_ops_ingestion.retrieval`) works end-to-end and how to verify it locally against PostgreSQL + `pgvector`.

---

## 1. How Hybrid Retrieval Works

Every call to `HybridEvidenceRetriever.search(EvidenceQuery)` executes five deterministic steps (with **zero generative LLM calls**—only `gemini-embedding-001` query embedding):

```mermaid
flowchart LR
    Q["EvidenceQuery<br/>(query, filters, top_k, weights)"] --> V["1. Pydantic Validation<br/>(extra='forbid', bounds)"]
    V --> F["2. Filter & as_of Resolution<br/>(UTC timestamp + valid_from/valid_to)"]
    F --> D["3a. Dense Retrieval<br/>(PgvectorEmbeddingRetriever, 768-dim)"]
    F --> L["3b. Lexical Retrieval<br/>(PgvectorKeywordRetriever, tsvector)"]
    D --> G["4. Deterministic Post-Filter Guard<br/>(passes_filters)"]
    L --> G
    G --> R["5. Weighted RRF Fusion (k=60)<br/>+ Tie-Break -> top_k"]
```

### Step-by-Step Breakdown

1. **Strict Input Validation (`retrieval/models.py`):**
   - `EvidenceQuery` rejects blank `query` strings, enforces `1 <= top_k <= 20`, and requires `dense_weight + lexical_weight > 0` (defaults: `0.6` dense / `0.4` lexical).
   - `RetrievalFilters` enforces ISO 4217 `currency` (`^[A-Z]{3}$`) and `observed_before >= observed_after`.
2. **Metadata & Temporal Validity Filtering (`retrieval/filters.py`):**
   - `resolve_as_of(filters.as_of)` normalizes the reference timestamp to UTC (defaulting to current UTC time when `None`).
   - When `include_expired=False` (default), observations are retained only if:
     - `valid_from IS NULL OR valid_from <= as_of`, **and**
     - `valid_to IS NULL OR valid_to >= as_of`.
   - When `include_expired=True`, expired or future promotions remain eligible for historical queries.
3. **Dual Retrieval (`retrieval/adapters.py`):**
   - **Dense (`PgvectorEmbeddingRetriever`):** Embeds the query with `gemini-embedding-001` (`768` dimensions) and searches cosine similarity on the HNSW index—capturing synonyms and cross-language semantics (e.g., *"aceite de girasol"* matching *"Extra Virgin Olive Oil"*).
   - **Lexical (`PgvectorKeywordRetriever`):** Matches exact keywords/brands/merchants via PostgreSQL `tsvector`/BM25.
4. **Deterministic Post-Filter Guard (`passes_filters`):**
   - Re-checks all metadata and temporal bounds in Python after retrieval so stale promotions cannot leak through.
5. **Weighted Reciprocal Rank Fusion (`retrieval/hybrid.py`):**
   - Combines incompatible dense and lexical score scales using 1-indexed ranks with `k = 60`:
     $$\text{RRF}(d) = \frac{w_{\text{dense}}}{60 + r_{\text{dense}}(d)} + \frac{w_{\text{lexical}}}{60 + r_{\text{lexical}}(d)}$$
   - Ties break deterministically by `score` descending, `observed_at` descending, and `document_id` ascending.

---

## 2. Understanding Local Smoke Test Behavior

When running `examples/search_smoke.py` after ingesting `sample_receipt_uy.txt` and `sample_promo_uy.txt`:

- **Why expired promos don't appear:** `sample_promo_uy.txt` has validity `2026-12-18` to `2026-12-24`. Querying on `2026-12-26` with `include_expired=False` automatically filters out `Liquid Hand Soap` and `Toilet Paper 12-Roll`.
- **Why `lexical=None` appears on Spanish queries:** Indexed documents store English canonical names (e.g., `Whole Milk UHT`, `Liquid Laundry Detergent`) in `content`. Vector search still finds semantic matches (`dense=1`), while `tsvector` returns `None` unless matching tokens appear in the stored text.
- **Why an item not in the store still appears in `dense`:** Vector similarity ranks the closest `top_k` documents *among what is currently indexed* in `haystack_price_documents` (separate from Phase 1A seed rows in `price_observations`).

---

## 3. Local Smoke Test Commands

### Start PostgreSQL & Load Environment

```bash
docker compose up -d
cd services/ingestion
set -a && source ../../.env && set +a
```

### Ingest Sample Fixtures (if `haystack_price_documents` is empty)

```bash
uv run python examples/ingest_smoke.py
uv run python examples/ingest_smoke.py \
    --fixture tests/fixtures/sample_promo_uy.txt \
    --min-similarity 0.65
```

### Run Hybrid Search

```bash
uv run python examples/search_smoke.py "laundry detergent"
uv run python examples/search_smoke.py "milk"
```

### Inspect Catalog & Indexed Documents in PostgreSQL

```bash
# Canonical catalog items (Phase 1A)
docker compose exec postgres psql -U market_ops -d market_ops -c "
SELECT ci.canonical_name, c.slug AS category, ci.default_unit
FROM canonical_items ci
JOIN categories c ON c.id = ci.category_id
ORDER BY c.slug, ci.canonical_name;
"

# Indexed RAG documents (Phase 2A/2B)
docker compose exec postgres psql -U market_ops -d market_ops -c "
SELECT id,
       meta->>'canonical_name' AS item,
       meta->>'merchant' AS merchant,
       meta->>'unit_price' AS unit_price,
       meta->>'canonical_unit' AS unit,
       meta->>'valid_to' AS valid_to
FROM haystack_price_documents
LIMIT 20;
"
```
