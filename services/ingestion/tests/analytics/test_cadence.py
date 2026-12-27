"""Offline unit tests for Phase 4 deterministic replenishment cadence detection."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest

from market_ops_ingestion.analytics import (
    CadenceQuery,
    CanonicalItemRecord,
    InMemoryAnalyticsRepository,
    ItemNotFoundError,
    ObservationRecord,
    detect_replenishment_cadence,
)
from market_ops_ingestion.pricing import Unit


def _obs(
    item_id: object,
    observed_at: datetime,
    merchant: str = "Tienda Inglesa",
) -> ObservationRecord:
    return ObservationRecord(
        id=uuid4(),
        canonical_item_id=item_id,  # type: ignore[arg-type]
        merchant=merchant,
        channel="in_store",
        observed_at=observed_at,
        currency="UYU",
        total_price=Decimal("100.00"),
        quantity=Decimal("1"),
        unit=Unit.L,
        source_type="receipt",
    )


def test_detect_weekly_cadence_and_due_soon_status() -> None:
    item_id = uuid4()
    base = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
    repo = InMemoryAnalyticsRepository(
        items=[
            CanonicalItemRecord(
                id=item_id,
                canonical_name="Whole Milk UHT 1L",
                category_slug="alimento",
                default_unit=Unit.L,
            )
        ],
        observations=[
            _obs(item_id, base),
            _obs(item_id, base + timedelta(days=7)),
            _obs(item_id, base + timedelta(days=14)),
            _obs(item_id, base + timedelta(days=22)),
        ],
    )

    result = detect_replenishment_cadence(
        repo,
        CadenceQuery(
            canonical_name="whole milk uht 1l",
            as_of=base + timedelta(days=27),
            due_soon_window_days=3,
        ),
    )

    assert result.classification == "weekly"
    assert result.purchase_event_count == 4
    assert result.observed_median_days == Decimal("7")
    assert result.effective_cadence_days == 7
    assert result.days_until_due == 2
    assert result.is_due_soon is True
    assert result.is_overdue is False


def test_detect_monthly_cadence_collapses_same_day_events_and_flags_overdue() -> None:
    item_id = uuid4()
    base = datetime(2026, 9, 1, 10, 0, tzinfo=UTC)
    repo = InMemoryAnalyticsRepository(
        items=[
            CanonicalItemRecord(
                id=item_id,
                canonical_name="Liquid Laundry Detergent 3L",
                category_slug="drogueria",
                default_unit=Unit.L,
            )
        ],
        observations=[
            _obs(item_id, base),
            _obs(item_id, base + timedelta(hours=2), merchant="Disco"),  # same UTC date
            _obs(item_id, base + timedelta(days=28)),
            _obs(item_id, base + timedelta(days=58)),
            _obs(item_id, base + timedelta(days=90)),
        ],
    )

    result = detect_replenishment_cadence(
        repo,
        CadenceQuery(
            canonical_item_id=item_id,
            as_of=base + timedelta(days=125),
        ),
    )

    assert result.classification == "monthly"
    assert result.purchase_event_count == 4
    assert result.observed_median_days == Decimal("30")
    assert result.effective_cadence_days == 30
    assert result.days_until_due == -5
    assert result.is_overdue is True
    assert result.is_due_soon is False


def test_detect_biweekly_irregular_and_insufficient_data() -> None:
    biweekly_id = uuid4()
    irregular_id = uuid4()
    sparse_id = uuid4()
    base = datetime(2026, 10, 1, 10, 0, tzinfo=UTC)

    repo = InMemoryAnalyticsRepository(
        items=[
            CanonicalItemRecord(
                id=biweekly_id,
                canonical_name="Coffee 500g",
                category_slug="alimento",
                default_unit=Unit.G,
            ),
            CanonicalItemRecord(
                id=irregular_id,
                canonical_name="Olive Oil 1L",
                category_slug="alimento",
                default_unit=Unit.L,
            ),
            CanonicalItemRecord(
                id=sparse_id,
                canonical_name="New Item",
                category_slug="alimento",
                default_unit=Unit.UNIT,
            ),
        ],
        observations=[
            _obs(biweekly_id, base),
            _obs(biweekly_id, base + timedelta(days=14)),
            _obs(irregular_id, base),
            _obs(irregular_id, base + timedelta(days=55)),
            _obs(sparse_id, base),
        ],
    )

    biweekly = detect_replenishment_cadence(
        repo, CadenceQuery(canonical_item_id=biweekly_id, as_of=base + timedelta(days=20))
    )
    irregular = detect_replenishment_cadence(
        repo, CadenceQuery(canonical_item_id=irregular_id, as_of=base + timedelta(days=60))
    )
    sparse = detect_replenishment_cadence(
        repo, CadenceQuery(canonical_item_id=sparse_id, as_of=base + timedelta(days=10))
    )
    overridden = detect_replenishment_cadence(
        repo,
        CadenceQuery(
            canonical_item_id=sparse_id,
            cadence_override_days=10,
            as_of=base + timedelta(days=10),
        ),
    )

    assert biweekly.classification == "biweekly"
    assert irregular.classification == "irregular"
    assert sparse.classification == "insufficient_data"
    assert sparse.next_expected_at is None
    assert sparse.is_due_soon is False
    assert overridden.classification == "weekly"
    assert overridden.effective_cadence_days == 10
    assert overridden.is_due_soon is True


def test_detect_cadence_raises_item_not_found() -> None:
    repo = InMemoryAnalyticsRepository()
    with pytest.raises(ItemNotFoundError):
        detect_replenishment_cadence(
            repo,
            CadenceQuery(canonical_name="Does Not Exist"),
        )
