"""FastAPI REST bridge exposing deterministic analytics and hybrid RAG retrieval."""

import os
from typing import Protocol
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from market_ops_ingestion.analytics import (
    AnalyticsRepositoryProtocol,
    BasketSplitRequest,
    BasketSplitResult,
    CadenceQuery,
    CadenceResult,
    ItemNotFoundError,
    PriceHistoryQuery,
    PriceHistoryResult,
    PriceSpikeQuery,
    PriceSpikeResult,
    PsycopgAnalyticsRepository,
    RepositoryUnavailableError,
    compute_basket_split,
    detect_replenishment_cadence,
    flag_price_spike,
    get_price_history,
)
from market_ops_ingestion.pipelines.models import (
    IngestedObservation,
    IngestionReport,
    ResolutionResult,
    SourceType,
)
from market_ops_ingestion.preferences import (
    HouseholdPreference,
    PreferenceDeleteResult,
    PreferenceListResult,
    PreferenceQuery,
    PreferenceRepositoryProtocol,
    PreferenceType,
    PreferenceUpsertRequest,
    PsycopgPreferenceRepository,
)
from market_ops_ingestion.pricing.exceptions import PricingError
from market_ops_ingestion.retrieval.models import EvidenceQuery, HybridRetrievalResult


class EvidenceRetrieverProtocol(Protocol):
    """Protocol for hybrid evidence retrieval used by the FastAPI bridge."""

    def search(self, query: EvidenceQuery) -> HybridRetrievalResult:
        """Execute bounded hybrid retrieval and return fused evidence."""


class IngestionServiceProtocol(Protocol):
    """Protocol for idempotent receipt/promo text ingestion."""

    def ingest_text(self, raw_text: str) -> IngestionReport:
        """Extract, resolve, normalize, and persist price observations."""


class IngestTextRequest(BaseModel):
    """Strict request schema for POST /v1/ingest."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    raw_text: str = Field(min_length=1, max_length=20000)
    source_type: SourceType | None = None
    merchant: str | None = Field(default=None, max_length=120)
    valid_from: str | None = Field(default=None, max_length=64)
    valid_to: str | None = Field(default=None, max_length=64)

    @field_validator("raw_text")
    @classmethod
    def _strip_raw_text(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("raw_text must not be empty")
        return trimmed


class IngestTextResult(BaseModel):
    """Strict response schema for POST /v1/ingest."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    inserted_count: int = Field(ge=0)
    skipped_duplicate_count: int = Field(ge=0)
    unresolved_count: int = Field(ge=0)
    merchant: str
    source_type: SourceType
    observations: list[IngestedObservation]
    unresolved_items: list[ResolutionResult]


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


def _build_default_preference_repository() -> PreferenceRepositoryProtocol | None:
    """Build PsycopgPreferenceRepository from DATABASE_URL when configured."""
    dsn = os.getenv("DATABASE_URL") or os.getenv("PG_CONN_STR")
    if not dsn or not dsn.strip():
        return None
    return PsycopgPreferenceRepository(dsn)


def _build_default_retriever() -> EvidenceRetrieverProtocol | None:
    """Build HybridEvidenceRetriever from environment when DB and Gemini keys are set."""
    dsn = os.getenv("DATABASE_URL") or os.getenv("PG_CONN_STR")
    api_key = os.getenv("GEMINI_API_KEY")
    if not dsn or not dsn.strip() or not api_key or not api_key.strip():
        return None

    from market_ops_ingestion.pipelines.adapters import (
        GeminiTextEmbedder,
        create_pgvector_document_store,
    )
    from market_ops_ingestion.retrieval import (
        HybridEvidenceRetriever,
        PgvectorDenseRetrieverAdapter,
        PgvectorLexicalRetrieverAdapter,
    )

    env_var = "DATABASE_URL" if os.getenv("DATABASE_URL") else "PG_CONN_STR"
    store = create_pgvector_document_store(connection_string_env_var=env_var)
    return HybridEvidenceRetriever(
        embedder=GeminiTextEmbedder(),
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


def _require_preference_repository(request: Request) -> PreferenceRepositoryProtocol:
    """Fetch configured preference repository or raise HTTP 503."""
    repo = getattr(request.app.state, "preference_repository", None)
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="preference repository is not configured",
        )
    return repo


def _require_ingestion_service(request: Request) -> IngestionServiceProtocol:
    """Fetch configured ingestion service or raise HTTP 503."""
    service = getattr(request.app.state, "ingestion_service", None)
    if service is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ingestion service is not configured",
        )
    return service


def _parse_cors_origins() -> list[str]:
    """Parse allowed CORS origins from CORS_ALLOW_ORIGINS or return local Vite defaults."""
    raw = os.getenv("CORS_ALLOW_ORIGINS", "").strip()
    if not raw:
        return ["http://localhost:5173", "http://127.0.0.1:5173"]
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def _format_ingest_payload(body: IngestTextRequest) -> str:
    """Attach optional source metadata header when provided by the UI."""
    hints: list[str] = []
    if body.source_type is not None:
        hints.append(f"source_type={body.source_type.value}")
    if body.merchant and body.merchant.strip():
        hints.append(f"merchant={body.merchant.strip()}")
    if body.valid_from and body.valid_from.strip():
        hints.append(f"valid_from={body.valid_from.strip()}")
    if body.valid_to and body.valid_to.strip():
        hints.append(f"valid_to={body.valid_to.strip()}")
    if not hints:
        return body.raw_text
    return f"[{', '.join(hints)}]\n{body.raw_text}"


def create_app(
    *,
    analytics_repository: AnalyticsRepositoryProtocol | None = None,
    preference_repository: PreferenceRepositoryProtocol | None = None,
    retriever: EvidenceRetrieverProtocol | None = None,
    ingestion_service: IngestionServiceProtocol | None = None,
    load_env_defaults: bool = False,
) -> FastAPI:
    """Create the Phase 3A FastAPI REST bridge with injected or env-configured backends."""
    app = FastAPI(
        title="Market Ops Analytics & RAG Bridge",
        version="0.1.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=_parse_cors_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=["X-Trace-Id"],
    )

    @app.middleware("http")
    async def _trace_id_middleware(request: Request, call_next):
        incoming = request.headers.get("X-Trace-Id", "").strip()
        trace_id = incoming or str(uuid4())
        request.state.trace_id = trace_id
        response = await call_next(request)
        response.headers["X-Trace-Id"] = trace_id
        return response

    app.state.analytics_repository = (
        analytics_repository
        if analytics_repository is not None
        else (_build_default_repository() if load_env_defaults else None)
    )
    app.state.preference_repository = (
        preference_repository
        if preference_repository is not None
        else (_build_default_preference_repository() if load_env_defaults else None)
    )
    app.state.retriever = (
        retriever
        if retriever is not None
        else (_build_default_retriever() if load_env_defaults else None)
    )
    app.state.ingestion_service = ingestion_service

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

    @app.post("/v1/ingest", response_model=IngestTextResult)
    def ingest_text_endpoint(body: IngestTextRequest, request: Request) -> IngestTextResult:
        service = _require_ingestion_service(request)
        report = service.ingest_text(_format_ingest_payload(body))
        return IngestTextResult(
            inserted_count=len(report.ingested),
            skipped_duplicate_count=report.skipped_duplicates,
            unresolved_count=len(report.unresolved_items),
            merchant=report.extraction.receipt.merchant,
            source_type=report.extraction.receipt.source_type,
            observations=list(report.ingested),
            unresolved_items=list(report.unresolved_items),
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

    @app.post("/v1/analytics/cadence", response_model=CadenceResult)
    def replenishment_cadence(query: CadenceQuery, request: Request) -> CadenceResult:
        repo = _require_repository(request)
        return detect_replenishment_cadence(repo, query)

    @app.get("/v1/preferences", response_model=PreferenceListResult)
    def list_preferences(
        request: Request,
        pref_type: PreferenceType | None = None,
        category_slug: str | None = None,
        canonical_item_id: UUID | None = None,
        limit: int = Query(default=20, ge=1, le=50),
    ) -> PreferenceListResult:
        repo = _require_preference_repository(request)
        query = PreferenceQuery(
            pref_type=pref_type,
            category_slug=category_slug,
            canonical_item_id=canonical_item_id,
            limit=limit,
        )
        return repo.list_preferences(query)

    @app.post("/v1/preferences", response_model=HouseholdPreference)
    def upsert_preference(
        body: PreferenceUpsertRequest,
        request: Request,
    ) -> HouseholdPreference:
        repo = _require_preference_repository(request)
        return repo.upsert_preference(body)

    @app.delete("/v1/preferences/{pref_key}", response_model=PreferenceDeleteResult)
    def delete_preference(pref_key: str, request: Request) -> PreferenceDeleteResult:
        repo = _require_preference_repository(request)
        deleted = repo.delete_preference(pref_key)
        if not deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"preference not found: {pref_key}",
            )
        return PreferenceDeleteResult(deleted=True, pref_key=pref_key)

    return app


app = create_app(load_env_defaults=True)
