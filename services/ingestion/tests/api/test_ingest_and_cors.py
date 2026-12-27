"""Unit tests for Phase 6 FastAPI POST /v1/ingest and CORS middleware."""

from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from fastapi.testclient import TestClient

from market_ops_ingestion.api.app import create_app
from market_ops_ingestion.pipelines.models import (
    Channel,
    ExtractedLineItem,
    ExtractedReceipt,
    ExtractionResult,
    IngestedObservation,
    IngestionReport,
    SourceType,
)
from market_ops_ingestion.pricing.models import NormalizedPrice, Unit, UnitDimension


class _FakeIngestionService:
    def __init__(self) -> None:
        self.calls: list[str] = []

    def ingest_text(self, raw_text: str) -> IngestionReport:
        self.calls.append(raw_text)
        now = datetime(2026, 12, 27, 12, 0, tzinfo=UTC)
        item = ExtractedLineItem(
            raw_item_name="Yerba Canarias 1kg",
            total_price=Decimal("245.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
        )
        receipt = ExtractedReceipt(
            merchant="Tienda Inglesa",
            channel=Channel.IN_STORE,
            observed_at=now,
            currency="UYU",
            source_type=SourceType.RECEIPT,
            items=(item,),
        )
        observation = IngestedObservation(
            observation_id=uuid4(),
            canonical_item_id=uuid4(),
            canonical_name="Yerba Mate 1kg",
            category_slug="alimento",
            merchant="Tienda Inglesa",
            channel=Channel.IN_STORE,
            observed_at=now,
            currency="UYU",
            total_price=Decimal("245.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type=SourceType.RECEIPT,
            normalized_price=NormalizedPrice(
                unit_price=Decimal("245.0000"),
                canonical_unit=Unit.KG,
                canonical_quantity=Decimal("1"),
                dimension=UnitDimension.MASS,
                currency="UYU",
            ),
            prompt_version="v1",
            content_hash="a" * 64,
        )
        return IngestionReport(
            extraction=ExtractionResult(
                receipt=receipt,
                prompt_version="v1",
                model_name="fake-extractor",
                attempts=1,
            ),
            ingested=(observation,),
            unresolved_items=(),
            indexed_document_ids=(str(observation.observation_id),),
            skipped_duplicates=1,
        )


def test_ingest_endpoint_returns_503_when_unconfigured() -> None:
    app = create_app()
    client = TestClient(app)

    resp = client.post("/v1/ingest", json={"raw_text": "Yerba 1kg $245"})
    assert resp.status_code == 503
    assert "ingestion service" in resp.json()["detail"]


def test_ingest_endpoint_validates_and_delegates() -> None:
    fake_service = _FakeIngestionService()
    app = create_app(ingestion_service=fake_service)
    client = TestClient(app)

    # Empty or whitespace-only raw_text -> 422
    assert client.post("/v1/ingest", json={"raw_text": "   "}).status_code == 422
    # Extra field -> 422
    assert client.post("/v1/ingest", json={"raw_text": "ok", "extra": 1}).status_code == 422

    resp = client.post(
        "/v1/ingest",
        json={
            "raw_text": "Yerba Canarias 1kg $245",
            "source_type": "receipt",
            "merchant": "Tienda Inglesa",
            "valid_from": "2026-12-27",
            "valid_to": "2026-12-31",
        },
        headers={"X-Trace-Id": "trace-ingest-1"},
    )
    assert resp.status_code == 200
    assert resp.headers.get("X-Trace-Id") == "trace-ingest-1"
    data = resp.json()
    assert data["inserted_count"] == 1
    assert data["skipped_duplicate_count"] == 1
    assert data["unresolved_count"] == 0
    assert data["merchant"] == "Tienda Inglesa"
    assert len(data["observations"]) == 1
    assert "[source_type=receipt, merchant=Tienda Inglesa" in fake_service.calls[0]


def test_ingest_endpoint_without_metadata_passes_raw_text() -> None:
    fake_service = _FakeIngestionService()
    app = create_app(ingestion_service=fake_service)
    client = TestClient(app)

    resp = client.post("/v1/ingest", json={"raw_text": "Yerba Canarias 1kg $245"})
    assert resp.status_code == 200
    assert fake_service.calls[0] == "Yerba Canarias 1kg $245"


def test_cors_allows_vite_origin_and_exposes_trace_id(monkeypatch) -> None:
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "http://localhost:5173, http://example.test")
    app = create_app()
    client = TestClient(app)

    preflight = client.options(
        "/v1/ingest",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://localhost:5173"

    resp = client.get("/health", headers={"Origin": "http://example.test"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "http://example.test"
    assert "X-Trace-Id" in resp.headers.get("access-control-expose-headers", "")
