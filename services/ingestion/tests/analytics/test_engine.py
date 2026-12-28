"""Unit tests for Phase 3A deterministic Decimal analytics engine."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from market_ops_ingestion.analytics import (
    BasketItemRequest,
    BasketSplitRequest,
    CanonicalItemRecord,
    InMemoryAnalyticsRepository,
    ItemNotFoundError,
    ObservationRecord,
    PriceHistoryQuery,
    PriceSpikeQuery,
    compute_basket_split,
    flag_price_spike,
    get_price_history,
)
from market_ops_ingestion.pricing.exceptions import CurrencyMismatchError, IncompatibleUnitError
from market_ops_ingestion.pricing.models import Unit

AS_OF = datetime(2026, 12, 26, 12, 0, tzinfo=UTC)


def _sample_repo() -> tuple[InMemoryAnalyticsRepository, CanonicalItemRecord, CanonicalItemRecord]:
    milk = CanonicalItemRecord(
        id=uuid4(),
        canonical_name="Whole Milk UHT",
        category_slug="alimento",
        default_unit=Unit.L,
    )
    rice = CanonicalItemRecord(
        id=uuid4(),
        canonical_name="White Rice",
        category_slug="alimento",
        default_unit=Unit.KG,
    )
    observations = [
        # Milk history: 500ml at 30 UYU -> 60.0000/L, 1L at 52 UYU, 1L at 54 UYU
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Tienda Inglesa",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=30),
            currency="UYU",
            total_price=Decimal("30.00"),
            quantity=Decimal("500"),
            unit=Unit.ML,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Disco",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=15),
            currency="UYU",
            total_price=Decimal("52.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Tienda Inglesa",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=5),
            currency="UYU",
            total_price=Decimal("54.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="receipt",
        ),
        # Rice history: Disco 80/kg, Tienda Inglesa 70/kg (500g = 35)
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=rice.id,
            merchant="Disco",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=10),
            currency="UYU",
            total_price=Decimal("80.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=rice.id,
            merchant="Tienda Inglesa",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=4),
            currency="UYU",
            total_price=Decimal("35.00"),
            quantity=Decimal("500"),
            unit=Unit.G,
            source_type="receipt",
        ),
    ]
    return InMemoryAnalyticsRepository(items=[milk, rice], observations=observations), milk, rice


def test_contract_validation_rejects_invalid_bounds_and_floats() -> None:
    with pytest.raises(ValidationError):
        PriceHistoryQuery(canonical_name="   ")

    with pytest.raises(ValidationError):
        BasketItemRequest(canonical_name="Whole Milk UHT", quantity=1.5, unit=Unit.L)

    with pytest.raises(ValidationError):
        BasketSplitRequest(items=())

    with pytest.raises(ValidationError):
        BasketSplitRequest(
            items=(BasketItemRequest(canonical_name="Whole Milk UHT", quantity=1, unit=Unit.L),),
            max_merchants=0,
        )

    with pytest.raises(ValidationError):
        PriceSpikeQuery(canonical_name="Whole Milk UHT", spike_threshold_pct=0.2)


def test_get_price_history_normalizes_units_and_computes_stats() -> None:
    repo, milk, _ = _sample_repo()
    result = get_price_history(
        repo,
        PriceHistoryQuery(canonical_name="  whole milk uht ", as_of=AS_OF),
    )

    assert result.canonical_item_id == milk.id
    assert result.canonical_unit == Unit.L
    assert result.currency == "UYU"
    assert result.observation_count == 3
    assert result.min_unit_price == Decimal("52.0000")
    assert result.max_unit_price == Decimal("60.0000")
    assert result.median_unit_price == Decimal("54.0000")
    assert result.latest_unit_price == Decimal("54.0000")
    assert [p.observed_at for p in result.points] == sorted(p.observed_at for p in result.points)


def test_get_price_history_unknown_item_and_empty_window() -> None:
    repo, milk, _ = _sample_repo()
    with pytest.raises(ItemNotFoundError):
        get_price_history(repo, PriceHistoryQuery(canonical_name="Nonexistent Item", as_of=AS_OF))

    empty_res = get_price_history(
        repo,
        PriceHistoryQuery(canonical_item_id=milk.id, merchant="Tata", as_of=AS_OF),
    )
    assert empty_res.observation_count == 0
    assert empty_res.points == ()
    assert empty_res.median_unit_price is None


def test_get_price_history_mixed_currencies_raises() -> None:
    repo, milk, _ = _sample_repo()
    repo._observations.append(
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Amazon",
            channel="online",
            observed_at=AS_OF - timedelta(days=1),
            currency="USD",
            total_price=Decimal("2.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="manual",
        )
    )
    with pytest.raises(CurrencyMismatchError):
        get_price_history(repo, PriceHistoryQuery(canonical_item_id=milk.id, as_of=AS_OF))


def test_compute_basket_split_saves_over_single_merchant_baseline() -> None:
    repo, _, _ = _sample_repo()
    result = compute_basket_split(
        repo,
        BasketSplitRequest(
            items=(
                BasketItemRequest(canonical_name="Whole Milk UHT", quantity=2, unit=Unit.L),
                BasketItemRequest(canonical_name="White Rice", quantity=2, unit=Unit.KG),
            ),
            currency="UYU",
            max_merchants=3,
            as_of=AS_OF,
        ),
    )

    # Milk: Disco 52/L * 2 = 104.00; Rice: Tienda Inglesa 70/kg * 2 = 140.00 -> total 244.00
    assert result.total_cost == Decimal("244.00")
    assert set(result.merchants_used) == {"Disco", "Tienda Inglesa"}
    # Single merchant: Tienda Inglesa (54*2 + 70*2 = 248.00) vs Disco (52*2 + 80*2 = 264.00)
    assert result.single_merchant_baseline is not None
    assert result.single_merchant_baseline.merchant == "Tienda Inglesa"
    assert result.single_merchant_baseline.total_cost == Decimal("248.00")
    assert result.estimated_savings == Decimal("4.00")
    assert result.uncovered_items == ()


def test_compute_basket_split_respects_max_merchants_and_uncovered_items() -> None:
    repo, _, _ = _sample_repo()
    result = compute_basket_split(
        repo,
        BasketSplitRequest(
            items=(
                BasketItemRequest(canonical_name="Whole Milk UHT", quantity=2, unit=Unit.L),
                BasketItemRequest(canonical_name="White Rice", quantity=2, unit=Unit.KG),
                BasketItemRequest(canonical_name="Missing Item", quantity=1, unit=Unit.UNIT),
            ),
            currency="UYU",
            max_merchants=1,
            as_of=AS_OF,
        ),
    )

    assert len(result.merchants_used) == 1
    assert result.merchants_used == ("Tienda Inglesa",)
    assert result.total_cost == Decimal("248.00")
    assert result.estimated_savings == Decimal("0.00")
    assert len(result.uncovered_items) == 1
    assert result.uncovered_items[0].canonical_name == "Missing Item"


def test_compute_basket_split_filters_expired_promos_and_rejects_bad_unit() -> None:
    repo, milk, _ = _sample_repo()
    # Add a cheaper promo that already expired before AS_OF.
    repo._observations.append(
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=milk.id,
            merchant="Tata",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=2),
            currency="UYU",
            total_price=Decimal("40.00"),
            quantity=Decimal("1"),
            unit=Unit.L,
            source_type="promo",
            valid_from=AS_OF - timedelta(days=6),
            valid_to=AS_OF - timedelta(days=1),
        )
    )
    res = compute_basket_split(
        repo,
        BasketSplitRequest(
            items=(BasketItemRequest(canonical_name="Whole Milk UHT", quantity=1, unit=Unit.L),),
            as_of=AS_OF,
        ),
    )
    assert res.allocations[0].merchant == "Disco"
    assert res.total_cost == Decimal("52.00")

    with pytest.raises(IncompatibleUnitError):
        compute_basket_split(
            repo,
            BasketSplitRequest(
                items=(
                    BasketItemRequest(canonical_name="Whole Milk UHT", quantity=1, unit=Unit.KG),
                ),
                as_of=AS_OF,
            ),
        )


def test_flag_price_spike_detects_spike_ok_and_insufficient_data() -> None:
    coffee = CanonicalItemRecord(
        id=uuid4(),
        canonical_name="Ground Coffee",
        category_slug="alimento",
        default_unit=Unit.KG,
    )
    obs = [
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=coffee.id,
            merchant="Disco",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=40),
            currency="UYU",
            total_price=Decimal("100.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=coffee.id,
            merchant="Disco",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=30),
            currency="UYU",
            total_price=Decimal("100.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=coffee.id,
            merchant="Disco",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=20),
            currency="UYU",
            total_price=Decimal("100.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=coffee.id,
            merchant="Disco",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("125.00"),
            quantity=Decimal("1"),
            unit=Unit.KG,
            source_type="receipt",
        ),
    ]
    repo = InMemoryAnalyticsRepository(items=[coffee], observations=obs)

    spike = flag_price_spike(repo, PriceSpikeQuery(canonical_name="Ground Coffee", as_of=AS_OF))
    assert spike.status == "spike"
    assert spike.is_spike is True
    assert spike.baseline_median == Decimal("100.0000")
    assert spike.delta_pct == Decimal("0.2500")

    ok = flag_price_spike(
        repo,
        PriceSpikeQuery(
            canonical_name="Ground Coffee",
            spike_threshold_pct=Decimal("0.30"),
            as_of=AS_OF,
        ),
    )
    assert ok.status == "ok"
    assert ok.is_spike is False

    insufficient = flag_price_spike(
        repo,
        PriceSpikeQuery(
            canonical_name="Ground Coffee",
            min_baseline_points=5,
            as_of=AS_OF,
        ),
    )
    assert insufficient.status == "insufficient_data"
    assert insufficient.is_spike is False
    assert insufficient.baseline_median is None


def test_compute_basket_split_greedy_drop_and_subset_fallback() -> None:
    item_a = CanonicalItemRecord(
        id=uuid4(), canonical_name="Item A", category_slug="alimento", default_unit=Unit.UNIT
    )
    item_b = CanonicalItemRecord(
        id=uuid4(), canonical_name="Item B", category_slug="alimento", default_unit=Unit.UNIT
    )
    item_c = CanonicalItemRecord(
        id=uuid4(), canonical_name="Item C", category_slug="alimento", default_unit=Unit.UNIT
    )
    # 3 merchants where each item has a different cheapest merchant, but max_merchants=1
    # forces dropping down to a single merchant covering all 3 items.
    obs = [
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_a.id,
            merchant="M1",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("10.00"),
            quantity=Decimal("1"),
            unit=Unit.UNIT,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_a.id,
            merchant="M3",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("15.00"),
            quantity=Decimal("1"),
            unit=Unit.UNIT,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_b.id,
            merchant="M2",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("10.00"),
            quantity=Decimal("1"),
            unit=Unit.UNIT,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_b.id,
            merchant="M3",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("15.00"),
            quantity=Decimal("1"),
            unit=Unit.UNIT,
            source_type="receipt",
        ),
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_c.id,
            merchant="M3",
            channel="in_store",
            observed_at=AS_OF - timedelta(days=1),
            currency="UYU",
            total_price=Decimal("15.00"),
            quantity=Decimal("1"),
            unit=Unit.UNIT,
            source_type="receipt",
        ),
    ]
    repo = InMemoryAnalyticsRepository(items=[item_a, item_b, item_c], observations=obs)
    res = compute_basket_split(
        repo,
        BasketSplitRequest(
            items=(
                BasketItemRequest(canonical_name="Item A", quantity=1, unit=Unit.UNIT),
                BasketItemRequest(canonical_name="Item B", quantity=1, unit=Unit.UNIT),
                BasketItemRequest(canonical_name="Item C", quantity=1, unit=Unit.UNIT),
            ),
            currency="UYU",
            max_merchants=1,
            as_of=AS_OF,
        ),
    )
    assert res.merchants_used == ("M3",)
    assert res.total_cost == Decimal("45.00")


def test_flag_price_spike_unknown_item_and_no_valid_obs() -> None:
    empty_repo = InMemoryAnalyticsRepository(items=[], observations=[])
    with pytest.raises(ItemNotFoundError):
        flag_price_spike(empty_repo, PriceSpikeQuery(canonical_name="Unknown Item", as_of=AS_OF))

    coffee = CanonicalItemRecord(
        id=uuid4(),
        canonical_name="Ground Coffee",
        category_slug="alimento",
        default_unit=Unit.KG,
    )
    repo_no_obs = InMemoryAnalyticsRepository(items=[coffee], observations=[])
    no_obs = flag_price_spike(
        repo_no_obs, PriceSpikeQuery(canonical_name="Ground Coffee", as_of=AS_OF)
    )
    assert no_obs.status == "insufficient_data"
    assert no_obs.reason == "no price observations found in lookback window"


def test_psycopg_analytics_repository_queries_and_error_handling(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from market_ops_ingestion.analytics import repository as repo_mod
    from market_ops_ingestion.analytics.exceptions import RepositoryUnavailableError

    with pytest.raises(ValueError):
        repo_mod.PsycopgAnalyticsRepository("   ")

    item_id = uuid4()
    obs_id = uuid4()

    class FakeCursor:
        def __init__(self, rows: list[tuple[object, ...]]) -> None:
            self._rows = rows

        def __enter__(self) -> "FakeCursor":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def execute(self, sql: str, params: tuple[object, ...]) -> None:
            self.sql = sql
            self.params = params

        def fetchone(self) -> tuple[object, ...] | None:
            return self._rows[0] if self._rows else None

        def fetchall(self) -> list[tuple[object, ...]]:
            return self._rows

    class FakeConn:
        def __init__(self, rows: list[tuple[object, ...]]) -> None:
            self._rows = rows

        def __enter__(self) -> "FakeConn":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def cursor(self) -> FakeCursor:
            return FakeCursor(self._rows)

    repo = repo_mod.PsycopgAnalyticsRepository("postgresql://user:pass@localhost:5432/db")
    assert repo.get_canonical_item() is None

    monkeypatch.setattr(
        repo_mod.psycopg,
        "connect",
        lambda dsn: FakeConn([(item_id, "Whole Milk UHT", "alimento", "l")]),
    )
    found = repo.get_canonical_item(canonical_name="Whole Milk UHT")
    assert found is not None
    assert found.id == item_id
    assert found.default_unit == Unit.L

    monkeypatch.setattr(
        repo_mod.psycopg,
        "connect",
        lambda dsn: FakeConn(
            [
                (
                    obs_id,
                    item_id,
                    "Disco",
                    "in_store",
                    AS_OF - timedelta(days=1),
                    "UYU",
                    Decimal("52.00"),
                    Decimal("1"),
                    "l",
                    "receipt",
                    None,
                    None,
                    None,
                    None,
                    None,
                )
            ]
        ),
    )
    obs_list = repo.list_price_observations(
        canonical_item_id=item_id,
        since=AS_OF - timedelta(days=7),
        until=AS_OF,
        merchant="Disco",
        currency="UYU",
    )
    assert len(obs_list) == 1
    assert obs_list[0].merchant == "Disco"

    def _fail_connect(dsn: str) -> object:
        raise repo_mod.psycopg.OperationalError("connection refused")

    monkeypatch.setattr(repo_mod.psycopg, "connect", _fail_connect)
    with pytest.raises(RepositoryUnavailableError):
        repo.get_canonical_item(canonical_item_id=item_id)
    with pytest.raises(RepositoryUnavailableError):
        repo.list_price_observations(
            canonical_item_id=item_id,
            since=AS_OF - timedelta(days=7),
            until=AS_OF,
        )
