"""FastAPI REST bridge exposing deterministic analytics and hybrid RAG retrieval."""

import os
from typing import Protocol

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

from market_ops_ingestion.analytics import (
    AnalyticsRepositoryProtocol,
    BasketSplitRequest,
    BasketSplitResult,
    ItemNotFoundError,
    PriceHistoryQuery,
    PriceHistoryResult,
    PriceSpikeQuery,
    PriceSpikeResult,
    PsycopgAnalyticsRepository,
    RepositoryUnavailableError,
    compute_basket_split,
    flag_price_spike,
    get_price_history,
)
from market_ops_ingestion.pricing.exceptions import PricingError
from market_ops_ingestion.retrieval.models import EvidenceQuery, HybridRetrievalResult


class EvidenceRetrieverProtocol(Protocol):
    """Protocol for hybrid evidence retrieval used by the FastAPI bridge."""

    def search(self, query: EvidenceQuery) -> HybridRetrievalResult:
        """Execute bounded hybrid retrieval and return fused evidence."""


class HealthResponse(BaseModel):
    """Strict health check response schema."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    status: str
    db_configured: bool
    retriever_configured: bool


def _build_default_repository() -> AnalyticsRepositoryProtocol | None:
    """Build PsycopgAnalyticsRepository from DATABASE_URL when configured."""
    dsn = os.getenv("DATABASE_URL") or os.getenv("PG_CONN_STR")
    if not dsn or not dsn.strip():
        return None
    return PsycopgAnalyticsRepository(dsn)


def _build_default_retriever() -> EvidenceRetrieverProtocol | None:
    """Build HybridEvidenceRetriever from environment when DB and Gemini keys are set."""
    dsn = os.getenv("DATABASE_URL") or os.getenv("PG_CONN_STR")
    api_key = os.getenv("GEMINI_API_KEY")
    if not dsn or not dsn.strip() or not api_key or not api_key.strip():
        return None

    from haystack.utils import Secret
    from haystack_integrations.document_stores.pgvector import PgvectorDocumentStore

    from market_ops_ingestion.pipelines.adapters import GeminiTextEmbedder
    from market_ops_ingestion.retrieval import (
        HybridEvidenceRetriever,
        PgvectorDenseRetrieverAdapter,
        PgvectorLexicalRetrieverAdapter,
    )

    store = PgvectorDocumentStore(
        connection_string=Secret.from_token(dsn),
        table_name=os.getenv("HAYSTACK_TABLE_NAME", "haystack_price_documents"),
        embedding_dimension=768,
        vector_function="cosine_similarity",
        search_strategy="hnsw",
        create_extension=False,
        recreate_table=False,
    )
    return HybridEvidenceRetriever(
        query_embedder=GeminiTextEmbedder(api_key=api_key),
        dense_retriever=PgvectorDenseRetrieverAdapter(store),
        lexical_retriever=PgvectorLexicalRetrieverAdapter(store),
    )


def _require_repository(request: Request) -> AnalyticsRepositoryProtocol:
    """Fetch configured analytics repository or raise HTTP 503."""
    repo = getattr(request.app.state, "analytics_repository", None)
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="analytics repository is not configured",
        )
    return repo


def _require_retriever(request: Request) -> EvidenceRetrieverProtocol:
    """Fetch configured hybrid retriever or raise HTTP 503."""
    retriever = getattr(request.app.state, "retriever", None)
    if retriever is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="hybrid evidence retriever is not configured",
        )
    return retriever


def create_app(
    *,
    analytics_repository: AnalyticsRepositoryProtocol | None = None,
    retriever: EvidenceRetrieverProtocol | None = None,
    load_env_defaults: bool = False,
) -> FastAPI:
    """Create the Phase 3A FastAPI REST bridge with injected or env-configured backends."""
    app = FastAPI(
        title="Market Ops Analytics & RAG Bridge",
        version="0.1.0",
    )
    app.state.analytics_repository = (
        analytics_repository
        if analytics_repository is not None
        else (_build_default_repository() if load_env_defaults else None)
    )
    app.state.retriever = (
        retriever
        if retriever is not None
        else (_build_default_retriever() if load_env_defaults else None)
    )

    @app.exception_handler(ItemNotFoundError)
    async def _handle_item_not_found(_request: Request, exc: ItemNotFoundError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc)},
        )

    @app.exception_handler(PricingError)
    async def _handle_pricing_error(_request: Request, exc: PricingError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"detail": str(exc)},
        )

    @app.exception_handler(RepositoryUnavailableError)
    async def _handle_repo_unavailable(
        _request: Request,
        exc: RepositoryUnavailableError,
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": str(exc)},
        )

    @app.get("/health", response_model=HealthResponse)
    def health(request: Request) -> HealthResponse:
        return HealthResponse(
            status="ok",
            db_configured=getattr(request.app.state, "analytics_repository", None) is not None,
            retriever_configured=getattr(request.app.state, "retriever", None) is not None,
        )

    @app.post("/v1/evidence/search", response_model=HybridRetrievalResult)
    def search_evidence(query: EvidenceQuery, request: Request) -> HybridRetrievalResult:
        active_retriever = _require_retriever(request)
        return active_retriever.search(query)

    @app.post("/v1/analytics/price-history", response_model=PriceHistoryResult)
    def price_history(query: PriceHistoryQuery, request: Request) -> PriceHistoryResult:
        repo = _require_repository(request)
        return get_price_history(repo, query)

    @app.post("/v1/analytics/basket-split", response_model=BasketSplitResult)
    def basket_split(body: BasketSplitRequest, request: Request) -> BasketSplitResult:
        repo = _require_repository(request)
        return compute_basket_split(repo, body)

    @app.post("/v1/analytics/price-spike", response_model=PriceSpikeResult)
    def price_spike(query: PriceSpikeQuery, request: Request) -> PriceSpikeResult:
        repo = _require_repository(request)
        return flag_price_spike(repo, query)

    return app


app = create_app(load_env_defaults=True)
