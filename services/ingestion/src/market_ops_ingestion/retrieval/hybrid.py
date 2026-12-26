"""Hybrid dense + lexical retriever with weighted Reciprocal Rank Fusion (RRF)."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID

from haystack.dataclasses import Document

from market_ops_ingestion.pipelines.models import Channel, SourceType
from market_ops_ingestion.pricing.models import Unit
from market_ops_ingestion.retrieval.filters import (
    build_haystack_filters,
    parse_iso_datetime,
    passes_filters,
    resolve_as_of,
)
from market_ops_ingestion.retrieval.models import (
    EvidenceQuery,
    HybridRetrievalResult,
    RetrievedEvidence,
)

RRF_K = 60


class QueryEmbedderProtocol(Protocol):
    """Protocol for embedding query strings into dense vectors."""

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]: ...


class DenseRetrieverProtocol(Protocol):
    """Protocol for dense vector retrieval over Haystack Documents."""

    def retrieve(
        self,
        query_embedding: list[float],
        *,
        filters: dict[str, Any] | None,
        top_k: int,
    ) -> list[Document]: ...


class LexicalRetrieverProtocol(Protocol):
    """Protocol for lexical/keyword retrieval over Haystack Documents."""

    def retrieve(
        self,
        query: str,
        *,
        filters: dict[str, Any] | None,
        top_k: int,
    ) -> list[Document]: ...


@dataclass
class _CandidateEntry:
    document: Document
    dense_rank: int | None = None
    lexical_rank: int | None = None


def _to_retrieved_evidence(
    entry: _CandidateEntry,
    *,
    score: float,
) -> RetrievedEvidence:
    doc = entry.document
    meta = doc.meta or {}
    observed_at = parse_iso_datetime(meta.get("observed_at"))
    if observed_at is None:
        raise ValueError(f"Document {doc.id!r} is missing required observed_at metadata")

    category_slug = str(meta.get("category") or meta.get("category_slug") or "")
    return RetrievedEvidence(
        document_id=str(doc.id),
        canonical_item_id=UUID(str(meta["canonical_item_id"])),
        canonical_name=str(meta["canonical_name"]),
        category_slug=category_slug,
        merchant=str(meta["merchant"]),
        channel=Channel(str(meta["channel"])),
        source_type=SourceType(str(meta["source_type"])),
        observed_at=observed_at,
        valid_from=parse_iso_datetime(meta.get("valid_from")),
        valid_to=parse_iso_datetime(meta.get("valid_to")),
        currency=str(meta["currency"]),
        normalized_unit_price=Decimal(str(meta["unit_price"])),
        normalized_unit=Unit(str(meta["canonical_unit"])),
        content=doc.content or "",
        score=score,
        dense_rank=entry.dense_rank,
        lexical_rank=entry.lexical_rank,
    )


class HybridEvidenceRetriever:
    """Combines dense pgvector similarity and lexical search via weighted RRF."""

    def __init__(
        self,
        *,
        embedder: QueryEmbedderProtocol,
        dense_retriever: DenseRetrieverProtocol,
        lexical_retriever: LexicalRetrieverProtocol,
    ) -> None:
        self._embedder = embedder
        self._dense_retriever = dense_retriever
        self._lexical_retriever = lexical_retriever

    def search(self, request: EvidenceQuery) -> HybridRetrievalResult:
        """Execute metadata-filtered hybrid retrieval and return RRF-ranked evidence."""
        as_of = resolve_as_of(request.filters.as_of)
        haystack_filters = build_haystack_filters(request.filters, as_of=as_of)
        candidate_limit = max(request.top_k * 3, 20)

        dense_docs: list[Document] = []
        if request.dense_weight > 0.0:
            embeddings = self._embedder.embed_texts([request.query])
            if embeddings:
                dense_docs = self._dense_retriever.retrieve(
                    embeddings[0],
                    filters=haystack_filters,
                    top_k=candidate_limit,
                )

        lexical_docs: list[Document] = []
        if request.lexical_weight > 0.0:
            lexical_docs = self._lexical_retriever.retrieve(
                request.query,
                filters=haystack_filters,
                top_k=candidate_limit,
            )

        candidates: dict[str, _CandidateEntry] = {}

        dense_rank = 0
        for doc in dense_docs:
            if not passes_filters(doc.meta or {}, request.filters, as_of=as_of):
                continue
            doc_id = str(doc.id)
            if doc_id in candidates and candidates[doc_id].dense_rank is not None:
                continue
            dense_rank += 1
            entry = candidates.setdefault(doc_id, _CandidateEntry(document=doc))
            entry.dense_rank = dense_rank

        lexical_rank = 0
        for doc in lexical_docs:
            if not passes_filters(doc.meta or {}, request.filters, as_of=as_of):
                continue
            doc_id = str(doc.id)
            if doc_id in candidates and candidates[doc_id].lexical_rank is not None:
                continue
            lexical_rank += 1
            entry = candidates.setdefault(doc_id, _CandidateEntry(document=doc))
            entry.lexical_rank = lexical_rank

        scored: list[RetrievedEvidence] = []
        for entry in candidates.values():
            rrf_score = 0.0
            if entry.dense_rank is not None and request.dense_weight > 0.0:
                rrf_score += request.dense_weight / (RRF_K + entry.dense_rank)
            if entry.lexical_rank is not None and request.lexical_weight > 0.0:
                rrf_score += request.lexical_weight / (RRF_K + entry.lexical_rank)
            scored.append(_to_retrieved_evidence(entry, score=rrf_score))

        scored.sort(
            key=lambda item: (
                -item.score,
                -item.observed_at.timestamp(),
                item.document_id,
            )
        )

        return HybridRetrievalResult(
            query=request.query,
            as_of=as_of,
            total_candidates=len(scored),
            items=tuple(scored[: request.top_k]),
        )
