"""Unit tests for Phase 2B retrieval contracts, filter translation, and temporal validity."""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from market_ops_ingestion.pipelines.models import Channel, SourceType
from market_ops_ingestion.retrieval.filters import (
    build_haystack_filters,
    passes_filters,
    resolve_as_of,
)
from market_ops_ingestion.retrieval.models import EvidenceQuery, RetrievalFilters


def _sample_meta(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "observation_id": "11111111-1111-1111-1111-111111111111",
        "canonical_item_id": "22222222-2222-2222-2222-222222222222",
        "canonical_name": "Lavandina Clasica",
        "category": "drogueria",
        "merchant": "Carrefour",
        "channel": "in_store",
        "observed_at": "2026-12-20T12:00:00+00:00",
        "valid_from": None,
        "valid_to": None,
        "source_type": "receipt",
        "currency": "ARS",
        "unit_price": "1250.00",
        "canonical_unit": "l",
    }
    base.update(overrides)
    return base


def test_evidence_query_validation_rejects_invalid_inputs() -> None:
    with pytest.raises(ValidationError):
        EvidenceQuery(query="   ")

    with pytest.raises(ValidationError):
        EvidenceQuery(query="lavandina", top_k=0)

    with pytest.raises(ValidationError):
        EvidenceQuery(query="lavandina", top_k=21)

    with pytest.raises(ValidationError):
        EvidenceQuery(query="lavandina", dense_weight=0.0, lexical_weight=0.0)

    with pytest.raises(ValidationError):
        EvidenceQuery(query="lavandina", extra_field="nope")  # type: ignore[call-arg]


def test_retrieval_filters_validation_rejects_bad_currency_and_range() -> None:
    with pytest.raises(ValidationError):
        RetrievalFilters(currency="ars")

    with pytest.raises(ValidationError):
        RetrievalFilters(
            observed_after=datetime(2026, 12, 25, tzinfo=UTC),
            observed_before=datetime(2026, 12, 20, tzinfo=UTC),
        )


def test_resolve_as_of_normalizes_naive_and_defaults_to_utc() -> None:
    naive = datetime(2026, 12, 26, 10, 0, 0)
    assert resolve_as_of(naive) == datetime(2026, 12, 26, 10, 0, 0, tzinfo=UTC)
    assert resolve_as_of(None).tzinfo is UTC


def test_build_haystack_filters_includes_temporal_and_metadata_clauses() -> None:
    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    filters = RetrievalFilters(
        category_slugs=("drogueria",),
        merchants=("Carrefour", "Dia"),
        channels=(Channel.IN_STORE,),
        source_types=(SourceType.PROMO,),
        currency="ARS",
        observed_after=datetime(2026, 12, 1, tzinfo=UTC),
        observed_before=datetime(2026, 12, 31, tzinfo=UTC),
    )

    built = build_haystack_filters(filters, as_of=as_of)
    assert built is not None
    assert built["operator"] == "AND"
    fields = {cond.get("field") for cond in built["conditions"] if "field" in cond}
    assert fields == {
        "meta.category",
        "meta.merchant",
        "meta.channel",
        "meta.source_type",
        "meta.currency",
        "meta.observed_at",
    }
    or_blocks = [cond for cond in built["conditions"] if cond.get("operator") == "OR"]
    assert len(or_blocks) == 2


def test_build_haystack_filters_returns_none_when_unconstrained_and_include_expired() -> None:
    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    assert build_haystack_filters(RetrievalFilters(include_expired=True), as_of=as_of) is None


def test_passes_filters_enforces_temporal_validity_and_include_expired() -> None:
    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    active_promo = _sample_meta(
        source_type="promo",
        valid_from="2026-12-20T00:00:00+00:00",
        valid_to="2026-12-30T23:59:59+00:00",
    )
    expired_promo = _sample_meta(
        source_type="promo",
        valid_from="2026-12-01T00:00:00+00:00",
        valid_to="2026-12-20T23:59:59+00:00",
    )
    future_promo = _sample_meta(
        source_type="promo",
        valid_from="2026-12-30T00:00:00+00:00",
        valid_to="2027-01-05T00:00:00+00:00",
    )
    non_expiring_receipt = _sample_meta(valid_from=None, valid_to=None)

    default_filters = RetrievalFilters(as_of=as_of, include_expired=False)
    assert passes_filters(active_promo, default_filters, as_of=as_of) is True
    assert passes_filters(non_expiring_receipt, default_filters, as_of=as_of) is True
    assert passes_filters(expired_promo, default_filters, as_of=as_of) is False
    assert passes_filters(future_promo, default_filters, as_of=as_of) is False

    historical_filters = RetrievalFilters(as_of=as_of, include_expired=True)
    assert passes_filters(expired_promo, historical_filters, as_of=as_of) is True
    assert passes_filters(future_promo, historical_filters, as_of=as_of) is True


def test_passes_filters_checks_metadata_fields() -> None:
    as_of = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    meta = _sample_meta(category="alimento", merchant="Dia", channel="online", currency="ARS")

    assert (
        passes_filters(meta, RetrievalFilters(category_slugs=("drogueria",)), as_of=as_of) is False
    )
    assert passes_filters(meta, RetrievalFilters(merchants=("Coto",)), as_of=as_of) is False
    assert passes_filters(meta, RetrievalFilters(channels=(Channel.FAIR,)), as_of=as_of) is False
    assert passes_filters(meta, RetrievalFilters(currency="USD"), as_of=as_of) is False
    assert (
        passes_filters(
            meta,
            RetrievalFilters(
                category_slugs=("alimento",),
                merchants=("Dia",),
                channels=(Channel.ONLINE,),
                currency="ARS",
            ),
            as_of=as_of,
        )
        is True
    )
