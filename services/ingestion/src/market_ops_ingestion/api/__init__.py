"""Phase 3A FastAPI REST bridge package."""

from market_ops_ingestion.api.app import (
    EvidenceRetrieverProtocol,
    HealthResponse,
    app,
    create_app,
)

__all__ = [
    "EvidenceRetrieverProtocol",
    "HealthResponse",
    "app",
    "create_app",
]
