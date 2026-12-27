"""FastAPI TestClient tests for Phase 3A REST bridge endpoints."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

from fastapi.testclient import TestClient

from market_ops_ingestion.analytics import (
    CanonicalItemRecord,
    InMemoryAnalyticsRepository,
    ObservationRecord,
)
from market_ops_ingestion.api import create_app
from market_ops_ingestion.pricing.models import Unit
from market_ops_ingestion.retrieval.models import (
    EvidenceQuery,
    HybridRetrievalResult,
    RetrievedEvidence,
)


class _FakeRetriever:
    def search(self, query: EvidenceQuery) -> HybridRetrievalResult:
        return HybridRetrievalResult(
            query=query.query,
            as_of=datetime(2026, 12, 26, 12, 0, tzinfo=UTC),
            total_candidates=1,
            items=(
                RetrievedEvidence(
                    document_id="doc-1",
                    content="Whole Milk UHT 1L at Disco $52 UYU",
                    score=0.016,
                    dense_rank=1,
                    lexical_rank=1,
                    canonical_item_id=uuid4(),
                    canonical_name="Whole Milk UHT",
                    category_slug="alimento",
                    merchant="Disco",
                    channel="in_store",
                    source_type="receipt",
                    currency="UYU",
                    normalized_unit_price=Decimal("52.0000"),
                    normalized_unit="l",
                    observed_at=datetime(2026, 12, 20, 12, 0, tzinfo=UTC),
                ),
            ),
        )


def _build_test_repo() -> InMemoryAnalyticsRepository:
    as_of = datetime(2026, 12, 26, 12, 0, tzinfo=UTC)
    milk = CanonicalItemRecord(
        id=uuid4(),
        canonical_name="Whole Milk UHT",
        category_slug="alimento",
        default_unit=Unit.L,
    )
    observations = [
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Disco",
            channel="in_store",
            observed_at=as_of - timedelta(days=30),
            currency="UYU",
            total_price=Decimal("50.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Disco",
            channel="in_store",
            observed_at=as_of - timedelta(days=20),
            currency="UYU",
            total_price=Decimal("50.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Disco",
            channel="in_store",
            observed_at=as_of - timedelta(days=10),
            currency="UYU",
            total_price=Decimal("50.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Disco",
            channel="in_store",
            observed_at=as_of - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("65.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="receipt",
        ),
    ]
    return InMemoryAnalyticsRepository(items=[milk], observations=observations)


def test_health_and_unconfigured_503() -> None:
    app = create_app()
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok",
        "db_configured": False,
        "retriever_configured": False,
    }

    assert client.post("/v1/evidence/search", json={"query": "milk"}).status_code == 503
    assert (
        client.post(
            "/v1/analytics/price-history",
            json={"canonical_name": "Whole Milk UHT"},
        ).status_code
        == 503
    )


def test_evidence_search_and_analytics_endpoints() -> None:
    app = create_app(
        analytics_repository=_build_test_repo(),
        retriever=_FakeRetriever(),
    )
    client = TestClient(app)

    assert client.get("/health").json() == {
        "status": "ok",
        "db_configured": True,
        "retriever_configured": True,
    }

    search_resp = client.post("/v1/evidence/search", json={"query": "milk", "top_k": 5})
    assert search_resp.status_code == 200
    assert search_resp.json()["total_candidates"] == 1
    assert search_resp.json()["items"][0]["merchant"] == "Disco"

    # Validation bounds enforced (top_k > 20 -> 422)
    invalid_search = client.post("/v1/evidence/search", json={"query": "milk", "top_k": 25})
    assert invalid_search.status_code == 422

    # Price history
    hist_resp = client.post(
        "/v1/analytics/price-history",
        json={"canonical_name": "Whole Milk UHT", "as_of": "2026-12-26T12:00:00Z"},
    )
    assert hist_resp.status_code == 200
    assert hist_resp.json()["observation_count"] == 4
    assert hist_resp.json()["latest_unit_price"] == "65.0000"

    # Unknown item -> 404
    assert (
        client.post(
            "/v1/analytics/price-history",
            json={"canonical_name": "Unknown"},
        ).status_code
        == 404
    )

    # Basket split
    split_resp = client.post(
        "/v1/analytics/basket-split",
        json={
            "items": [{"canonical_name": "Whole Milk UHT", "quantity": "2", "unit": "l"}],
            "as_of": "2026-12-26T12:00:00Z",
        },
    )
    assert split_resp.status_code == 200
    assert split_resp.json()["total_cost"] == "130.00"

    # Incompatible unit -> 400
    bad_unit_resp = client.post(
        "/v1/analytics/basket-split",
        json={
            "items": [{"canonical_name": "Whole Milk UHT", "quantity": "2", "unit": "kg"}],
            "as_of": "2026-12-26T12:00:00Z",
        },
    )
    assert bad_unit_resp.status_code == 400

    # Price spike
    spike_resp = client.post(
        "/v1/analytics/price-spike",
        json={"canonical_name": "Whole Milk UHT", "as_of": "2026-12-26T12:00:00Z"},
    )
    assert spike_resp.status_code == 200

    # X-Trace-Id propagation and generation
    generated_trace_resp = client.get("/health")
    assert generated_trace_resp.headers.get("X-Trace-Id")

    echoed_trace_resp = client.get("/health", headers={"X-Trace-Id": "trace-phase5-check"})
    assert echoed_trace_resp.headers.get("X-Trace-Id") == "trace-phase5-check"
    assert spike_resp.json()["is_spike"] is True
    assert spike_resp.json()["status"] == "spike"
