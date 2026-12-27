"""Unit tests for HybridEvidenceRetriever RRF fusion, tie-breaking, and filtering."""

from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import pytest
from haystack.dataclasses import Document

from market_ops_ingestion.retrieval.hybrid import RRF_K, HybridEvidenceRetriever
from market_ops_ingestion.retrieval.models import EvidenceQuery, RetrievalFilters


class FakeEmbedder:
    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        self.calls.append(list(texts))
        return [[0.1, 0.2, 0.3] for _ in texts]


class FakeDenseRetriever:
    def __init__(self, docs: list[Document]) -> None:
        self._docs = docs
        self.last_filters: dict[str, Any] | None = None
        self.last_top_k: int | None = None

    def retrieve(
        self,
        query_embedding: list[float],
        *,
        filters: dict[str, Any] | None,
        top_k: int,
    ) -> list[Document]:
        self.last_filters = filters
        self.last_top_k = top_k
        return self._docs[:top_k]


class FakeLexicalRetriever:
    def __init__(self, docs: list[Document]) -> None:
        self._docs = docs
        self.last_filters: dict[str, Any] | None = None
        self.last_top_k: int | None = None

    def retrieve(
        self,
        query: str,
        *,
        filters: dict[str, Any] | None,
        top_k: int,
    ) -> list[Document]:
        self.last_filters = filters
        self.last_top_k = top_k
        return self._docs[:top_k]


def _make_doc(
    doc_id: str,
    *,
    name: str = "Lavandina Clasica",
    category: str = "drogueria",
    merchant: str = "Carrefour",
    observed_at: str = "2026-12-20T12:00:00+00:00",
    valid_from: str | None = None,
    valid_to: str | None = None,
    unit_price: str = "1250.00",
) -> Document:
    return Document(
        id=doc_id,
        content=f"item: {name} | merchant: {merchant} | unit_price: {unit_price} ARS/l",
        meta={
            "observation_id": doc_id,
            "canonical_item_id": "22222222-2222-2222-2222-222222222222",
            "canonical_name": name,
            "category": category,
            "merchant": merchant,
            "channel": "in_store",
            "observed_at": observed_at,
            "valid_from": valid_from,
            "valid_to": valid_to,
            "source_type": "promo" if valid_to else "receipt",
            "currency": "ARS",
            "unit_price": unit_price,
            "canonical_unit": "l",
        },
    )


def test_overlapping_document_outranks_single_retriever_hits() -> None:
    doc_a = _make_doc("doc-a", name="Lavandina Ayudin 2L")
    doc_b = _make_doc("doc-b", name="Cloro Concentrado")
    doc_c = _make_doc("doc-c", name="Lavandina Economica")

    retriever = HybridEvidenceRetriever(
        embedder=FakeEmbedder(),
        dense_retriever=FakeDenseRetriever([doc_b, doc_a]),
        lexical_retriever=FakeLexicalRetriever([doc_c, doc_a]),
    )

    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    result = retriever.search(
        EvidenceQuery(
            query="lavandina ayudin",
            filters=RetrievalFilters(as_of=as_of),
            top_k=5,
        )
    )

    assert result.total_candidates == 3
    assert [item.document_id for item in result.items] == ["doc-a", "doc-b", "doc-c"]

    expected_a = (0.6 / (RRF_K + 2)) + (0.4 / (RRF_K + 2))
    assert result.items[0].score == pytest.approx(expected_a)
    assert result.items[0].dense_rank == 2
    assert result.items[0].lexical_rank == 2
    assert result.items[0].normalized_unit_price == Decimal("1250.00")


def test_post_filter_drops_expired_promos_and_bounds_top_k() -> None:
    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    expired = _make_doc("doc-expired", valid_to="2026-12-21T00:00:00+00:00")
    valid_1 = _make_doc("doc-1", observed_at="2026-12-25T12:00:00+00:00")
    valid_2 = _make_doc("doc-2", observed_at="2026-12-24T12:00:00+00:00")
    valid_3 = _make_doc("doc-3", observed_at="2026-12-23T12:00:00+00:00")

    retriever = HybridEvidenceRetriever(
        embedder=FakeEmbedder(),
        dense_retriever=FakeDenseRetriever([expired, valid_1, valid_2, valid_3]),
        lexical_retriever=FakeLexicalRetriever([expired, valid_2, valid_3]),
    )

    result = retriever.search(
        EvidenceQuery(
            query="lavandina",
            filters=RetrievalFilters(as_of=as_of),
            top_k=2,
        )
    )

    assert result.total_candidates == 3
    assert len(result.items) == 2
    assert all(item.document_id != "doc-expired" for item in result.items)


def test_deterministic_tie_breaking_uses_observed_at_then_document_id() -> None:
    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    older = _make_doc("doc-a", observed_at="2026-12-10T12:00:00+00:00")
    newer = _make_doc("doc-z", observed_at="2026-12-25T12:00:00+00:00")

    retriever = HybridEvidenceRetriever(
        embedder=FakeEmbedder(),
        dense_retriever=FakeDenseRetriever([older]),
        lexical_retriever=FakeLexicalRetriever([newer]),
    )

    # Equal weights => both at rank 1 in their respective retriever => identical RRF score
    result = retriever.search(
        EvidenceQuery(
            query="lavandina",
            filters=RetrievalFilters(as_of=as_of),
            dense_weight=0.5,
            lexical_weight=0.5,
        )
    )

    assert [item.document_id for item in result.items] == ["doc-z", "doc-a"]


def test_empty_results_return_empty_hybrid_retrieval_result() -> None:
    retriever = HybridEvidenceRetriever(
        embedder=FakeEmbedder(),
        dense_retriever=FakeDenseRetriever([]),
        lexical_retriever=FakeLexicalRetriever([]),
    )

    result = retriever.search(EvidenceQuery(query="producto inexistente"))
    assert result.total_candidates == 0
    assert result.items == ()


def test_pgvector_retriever_adapters_delegate_to_haystack_retrievers(monkeypatch: object) -> None:
    from market_ops_ingestion.retrieval import adapters as retrieval_adapters

    class FakeHaystackRetriever:
        def __init__(self, *, document_store: object) -> None:
            self.document_store = document_store

        def run(self, **kwargs: object) -> dict[str, list[Document]]:
            return {"documents": [_make_doc("doc-adapter")]}

    monkeypatch.setattr(  # type: ignore[attr-defined]
        retrieval_adapters, "PgvectorEmbeddingRetriever", FakeHaystackRetriever
    )
    monkeypatch.setattr(  # type: ignore[attr-defined]
        retrieval_adapters, "PgvectorKeywordRetriever", FakeHaystackRetriever
    )

    dense = retrieval_adapters.PgvectorDenseRetrieverAdapter(object())  # type: ignore[arg-type]
    lexical = retrieval_adapters.PgvectorLexicalRetrieverAdapter(object())  # type: ignore[arg-type]
    assert [d.id for d in dense.retrieve([0.1, 0.2], filters=None, top_k=3)] == ["doc-adapter"]
    assert [d.id for d in lexical.retrieve("milk", filters=None, top_k=3)] == ["doc-adapter"]
