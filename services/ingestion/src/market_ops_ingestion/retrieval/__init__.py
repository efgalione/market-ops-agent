"""Phase 2B metadata-filtered hybrid retrieval package."""

from market_ops_ingestion.retrieval.adapters import (
    PgvectorDenseRetrieverAdapter,
    PgvectorLexicalRetrieverAdapter,
)
from market_ops_ingestion.retrieval.filters import (
    build_haystack_filters,
    passes_filters,
    resolve_as_of,
)
from market_ops_ingestion.retrieval.hybrid import (
    RRF_K,
    DenseRetrieverProtocol,
    HybridEvidenceRetriever,
    LexicalRetrieverProtocol,
    QueryEmbedderProtocol,
)
from market_ops_ingestion.retrieval.models import (
    EvidenceQuery,
    HybridRetrievalResult,
    RetrievalFilters,
    RetrievedEvidence,
)

__all__ = [
    "DenseRetrieverProtocol",
    "EvidenceQuery",
    "HybridEvidenceRetriever",
    "HybridRetrievalResult",
    "LexicalRetrieverProtocol",
    "PgvectorDenseRetrieverAdapter",
    "PgvectorLexicalRetrieverAdapter",
    "QueryEmbedderProtocol",
    "RRF_K",
    "RetrievalFilters",
    "RetrievedEvidence",
    "build_haystack_filters",
    "passes_filters",
    "resolve_as_of",
]
