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

_USE_COLOR = sys.stdout.isatty() and not os.getenv("NO_COLOR")


def _c(code: str, text: str) -> str:
    return f"\033[{code}m{text}\033[0m" if _USE_COLOR else text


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
    print(_c("1;35", "=== Market Ops Phase 2B Hybrid Search Smoke Test ==="))
    print(
        f"{_c('1;36', 'Query:')} {result.query!r} | "
        f"{_c('2', f'as_of={result.as_of.isoformat()}')} | "
        f"{_c('1;32', f'hits={len(result.items)}')}"
    )
    for idx, item in enumerate(result.items, start=1):
        price = f"{item.normalized_unit_price} {item.currency}/{item.normalized_unit.value}"
        print(
            f"  {_c('1;33', f'{idx}.')} {_c('2', f'[{item.score:.5f}]')} "
            f"{_c('1', item.canonical_name)} @ {_c('36', item.merchant)} "
            f"({_c('32', price)}) "
            f"{_c('2', f'dense={item.dense_rank} lexical={item.lexical_rank}')}"
        )


if __name__ == "__main__":
    main()
