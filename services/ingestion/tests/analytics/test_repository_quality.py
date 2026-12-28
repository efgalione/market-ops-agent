from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

from market_ops_ingestion.analytics.models import ObservationRecord
from market_ops_ingestion.analytics.repository import InMemoryAnalyticsRepository
from market_ops_ingestion.pricing.models import Unit


def test_in_memory_analytics_excludes_unqualified_sipc_prices() -> None:
    item_id = uuid4()
    observed_at = datetime(2026, 12, 20, tzinfo=UTC)
    observations = [
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="Disco",
            channel="in_store",
            observed_at=observed_at,
            currency="UYU",
            total_price=Decimal("100"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="catalog",
            source_provider="cambio_uruguay_sipc",
            freshness="fresh",
            source_verdict="ok",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="Devoto",
            channel="in_store",
            observed_at=observed_at,
            currency="UYU",
            total_price=Decimal("90"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="catalog",
            source_provider="cambio_uruguay_sipc",
            freshness="stale",
            source_verdict="ok",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="Ta-Ta",
            channel="in_store",
            observed_at=observed_at,
            currency="UYU",
            total_price=Decimal("80"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="catalog",
            source_provider="cambio_uruguay_sipc",
            freshness="fresh",
            source_verdict="suspect",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="ManualShop",
            channel="in_store",
            observed_at=observed_at,
            currency="UYU",
            total_price=Decimal("110"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="manual",
        ),
    ]
    repository = InMemoryAnalyticsRepository(observations=observations)

    results = repository.list_price_observations(
        canonical_item_id=item_id,
        since=observed_at - timedelta(days=1),
        until=observed_at + timedelta(days=1),
    )

    assert {row.merchant for row in results} == {"Disco", "ManualShop"}
