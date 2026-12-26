"""Production Haystack retriever adapters backed by PgvectorDocumentStore."""

from typing import Any

from haystack.dataclasses import Document
from haystack_integrations.components.retrievers.pgvector import (
    PgvectorEmbeddingRetriever,
    PgvectorKeywordRetriever,
)
from haystack_integrations.document_stores.pgvector import PgvectorDocumentStore


class PgvectorDenseRetrieverAdapter:
    """Adapter around Haystack PgvectorEmbeddingRetriever."""

    def __init__(self, document_store: PgvectorDocumentStore) -> None:
        self._retriever = PgvectorEmbeddingRetriever(document_store=document_store)

    def retrieve(
        self,
        query_embedding: list[float],
        *,
        filters: dict[str, Any] | None,
        top_k: int,
    ) -> list[Document]:
        result = self._retriever.run(
            query_embedding=query_embedding,
            filters=filters,
            top_k=top_k,
        )
        return list(result.get("documents", []))


class PgvectorLexicalRetrieverAdapter:
    """Adapter around Haystack PgvectorKeywordRetriever."""

    def __init__(self, document_store: PgvectorDocumentStore) -> None:
        self._retriever = PgvectorKeywordRetriever(document_store=document_store)

    def retrieve(
        self,
        query: str,
        *,
        filters: dict[str, Any] | None,
        top_k: int,
    ) -> list[Document]:
        result = self._retriever.run(
            query=query,
            filters=filters,
            top_k=top_k,
        )
        return list(result.get("documents", []))
