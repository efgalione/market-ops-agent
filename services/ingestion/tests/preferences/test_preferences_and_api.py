"""Offline unit and FastAPI bridge tests for Phase 4 preference memory and cadence API."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from market_ops_ingestion.analytics import (
    CanonicalItemRecord,
    InMemoryAnalyticsRepository,
    ItemNotFoundError,
    ObservationRecord,
    RepositoryUnavailableError,
)
from market_ops_ingestion.api import create_app
from market_ops_ingestion.preferences import (
    InMemoryPreferenceRepository,
    PreferenceQuery,
    PreferenceUpsertRequest,
    PsycopgPreferenceRepository,
)
from market_ops_ingestion.pricing import Unit


def test_in_memory_preference_repository_crud_and_filtering() -> None:
    repo = InMemoryPreferenceRepository()
    item_id = uuid4()

    created = repo.upsert_preference(
        PreferenceUpsertRequest(
            pref_key="pref.milk.brand",
            pref_type="brand_preference",
            category_slug="alimento",
            canonical_item_id=item_id,
            pref_value={"brand": "Conaprole"},
            notes="Prefer whole milk carton",
        )
    )
    assert created.pref_key == "pref.milk.brand"
    assert created.pref_value == {"brand": "Conaprole"}

    updated = repo.upsert_preference(
        PreferenceUpsertRequest(
            pref_key="pref.milk.brand",
            pref_type="brand_preference",
            category_slug="alimento",
            canonical_item_id=item_id,
            pref_value={"brand": "Parmalat"},
        )
    )
    assert updated.id == created.id
    assert updated.pref_value == {"brand": "Parmalat"}

    repo.upsert_preference(
        PreferenceUpsertRequest(
            pref_key="exclude.store.x",
            pref_type="excluded_merchant",
            pref_value={"merchant": "Store X"},
        )
    )

    filtered = repo.list_preferences(PreferenceQuery(pref_type="excluded_merchant", limit=10))
    assert filtered.count == 1
    assert filtered.preferences[0].pref_key == "exclude.store.x"

    assert repo.delete_preference("exclude.store.x") is True
    assert repo.delete_preference("exclude.store.x") is False


def test_api_cadence_and_preference_endpoints() -> None:
    item_id = uuid4()
    base = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
    analytics_repo = InMemoryAnalyticsRepository(
        items=[
            CanonicalItemRecord(
                id=item_id,
                canonical_name="Whole Milk UHT 1L",
                category_slug="alimento",
                default_unit=Unit.L,
            )
        ],
        observations=[
            ObservationRecord(
                id=uuid4(),
                canonical_item_id=item_id,
                merchant="Tienda Inglesa",
                channel="in_store",
                observed_at=base,
                currency="UYU",
                total_price=Decimal("55.00"),
                quantity=Decimal("1"),
                unit=Unit.L,
                source_type="receipt",
            ),
            ObservationRecord(
                id=uuid4(),
                canonical_item_id=item_id,
                merchant="Tienda Inglesa",
                channel="in_store",
                observed_at=base + timedelta(days=7),
                currency="UYU",
                total_price=Decimal("55.00"),
                quantity=Decimal("1"),
                unit=Unit.L,
                source_type="receipt",
            ),
        ],
    )
    pref_repo = InMemoryPreferenceRepository()
    client = TestClient(
        create_app(
            analytics_repository=analytics_repo,
            preference_repository=pref_repo,
        )
    )

    cadence_res = client.post(
        "/v1/analytics/cadence",
        json={
            "canonical_name": "Whole Milk UHT 1L",
            "as_of": (base + timedelta(days=12)).isoformat(),
        },
    )
    assert cadence_res.status_code == 200
    cadence_body = cadence_res.json()
    assert cadence_body["classification"] == "weekly"
    assert cadence_body["is_due_soon"] is True

    upsert_res = client.post(
        "/v1/preferences",
        json={
            "pref_key": "merchant.prefer.ti",
            "pref_type": "preferred_merchant",
            "pref_value": {"merchant": "Tienda Inglesa"},
            "notes": "Closest branch",
        },
    )
    assert upsert_res.status_code == 200
    assert upsert_res.json()["pref_key"] == "merchant.prefer.ti"

    list_res = client.get("/v1/preferences", params={"pref_type": "preferred_merchant"})
    assert list_res.status_code == 200
    assert list_res.json()["count"] == 1

    del_res = client.delete("/v1/preferences/merchant.prefer.ti")
    assert del_res.status_code == 200
    assert del_res.json() == {"deleted": True, "pref_key": "merchant.prefer.ti"}

    missing_del = client.delete("/v1/preferences/merchant.prefer.ti")
    assert missing_del.status_code == 404


def test_api_returns_503_when_preference_repository_unconfigured() -> None:
    client = TestClient(create_app())
    assert client.get("/v1/preferences").status_code == 503
    assert (
        client.post(
            "/v1/preferences",
            json={
                "pref_key": "k1",
                "pref_type": "budget_rule",
                "pref_value": {"max_weekly": 3000},
            },
        ).status_code
        == 503
    )
    assert client.delete("/v1/preferences/k1").status_code == 503


def test_psycopg_preference_repository_crud_and_error_handling() -> None:
    with pytest.raises(ValueError):
        PsycopgPreferenceRepository("   ")

    repo = PsycopgPreferenceRepository("postgresql://user:pass@localhost:5432/db")
    pref_id = uuid4()
    item_id = uuid4()
    now = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)

    cursor = MagicMock()
    cursor.fetchall.return_value = [
        (
            pref_id,
            "pref.milk.brand",
            "brand_preference",
            "alimento",
            item_id,
            {"brand": "Conaprole"},
            "Notes",
            now,
        )
    ]
    conn = MagicMock()
    conn.__enter__.return_value = conn
    conn.cursor.return_value.__enter__.return_value = cursor

    with patch("psycopg.connect", return_value=conn):
        listed = repo.list_preferences(
            PreferenceQuery(
                pref_type="brand_preference",
                category_slug="alimento",
                canonical_item_id=item_id,
                limit=10,
            )
        )
    assert listed.count == 1
    assert listed.preferences[0].pref_key == "pref.milk.brand"

    cursor.fetchone.side_effect = [
        (1,),  # categories lookup
        (
            pref_id,
            "pref.milk.brand",
            "brand_preference",
            item_id,
            {"brand": "Conaprole"},
            "Notes",
            now,
        ),
    ]
    with patch("psycopg.connect", return_value=conn):
        upserted = repo.upsert_preference(
            PreferenceUpsertRequest(
                pref_key="pref.milk.brand",
                pref_type="brand_preference",
                category_slug="alimento",
                canonical_item_id=item_id,
                pref_value={"brand": "Conaprole"},
                notes="Notes",
            )
        )
    assert upserted.id == pref_id
    assert upserted.category_slug == "alimento"

    cursor.fetchone.side_effect = [None]
    with (
        patch("psycopg.connect", return_value=conn),
        pytest.raises(ItemNotFoundError),
    ):
        repo.upsert_preference(
            PreferenceUpsertRequest(
                pref_key="pref.bad.cat",
                pref_type="budget_rule",
                category_slug="missing_cat",
                pref_value={"max": 100},
            )
        )

    cursor.rowcount = 1
    with patch("psycopg.connect", return_value=conn):
        assert repo.delete_preference("pref.milk.brand") is True

    with (
        patch("psycopg.connect", side_effect=psycopg.OperationalError("down")),
        pytest.raises(RepositoryUnavailableError),
    ):
        repo.list_preferences(PreferenceQuery())

    with (
        patch("psycopg.connect", side_effect=psycopg.OperationalError("down")),
        pytest.raises(RepositoryUnavailableError),
    ):
        repo.upsert_preference(
            PreferenceUpsertRequest(
                pref_key="pref.err",
                pref_type="budget_rule",
                pref_value={"max": 100},
            )
        )

    with (
        patch("psycopg.connect", side_effect=psycopg.OperationalError("down")),
        pytest.raises(RepositoryUnavailableError),
    ):
        repo.delete_preference("pref.err")
