"""Local smoke script for Phase 2B metadata-filtered hybrid retrieval.

Prerequisites:
    1. Start PostgreSQL + pgvector: `docker compose up -d`
    2. Ingest sample data: `uv run python examples/ingest_smoke.py`
    3. Export `DATABASE_URL` and `GEMINI_API_KEY` (or load `.env`)
    4. Run from `services/ingestion/`:
       `uv run python examples/search_smoke.py "lavandina ayudin"`
"""

import os
import sys

from market_ops_ingestion.pipelines.adapters import (
    GeminiTextEmbedder,
    create_pgvector_document_store,
)
from market_ops_ingestion.retrieval import (
    EvidenceQuery,
    HybridEvidenceRetriever,
    PgvectorDenseRetrieverAdapter,
    PgvectorLexicalRetrieverAdapter,
    RetrievalFilters,
)


def main() -> None:
    query_text = sys.argv[1] if len(sys.argv) > 1 else "lavandina"
    os.environ.setdefault(
        "DATABASE_URL",
        "postgresql://market_ops:market_ops_dev@localhost:5432/market_ops",
    )

    store = create_pgvector_document_store()
    retriever = HybridEvidenceRetriever(
        embedder=GeminiTextEmbedder(),
        dense_retriever=PgvectorDenseRetrieverAdapter(store),
        lexical_retriever=PgvectorLexicalRetrieverAdapter(store),
    )
    result = retriever.search(
        EvidenceQuery(
            query=query_text,
            filters=RetrievalFilters(include_expired=False),
            top_k=5,
        )
    )
    print(f"Query: {result.query!r} | as_of={result.as_of.isoformat()} | hits={len(result.items)}")
    for idx, item in enumerate(result.items, start=1):
        print(
            f"{idx}. [{item.score:.5f}] {item.canonical_name} @ {item.merchant} "
            f"({item.normalized_unit_price} {item.currency}/{item.normalized_unit.value}) "
            f"dense={item.dense_rank} lexical={item.lexical_rank}"
        )


if __name__ == "__main__":
    main()
