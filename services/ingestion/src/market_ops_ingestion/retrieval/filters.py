"""Deterministic Haystack metadata filter translation and temporal validity checks."""

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

from market_ops_ingestion.retrieval.models import RetrievalFilters


def resolve_as_of(as_of: datetime | None) -> datetime:
    """Normalize a reference timestamp to UTC, defaulting to current UTC time."""
    if as_of is None:
        return datetime.now(UTC)
    if as_of.tzinfo is None:
        return as_of.replace(tzinfo=UTC)
    return as_of.astimezone(UTC)


def parse_iso_datetime(value: object) -> datetime | None:
    """Parse an ISO-8601 string or datetime into a UTC-aware datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return resolve_as_of(value)
    if isinstance(value, str):
        return resolve_as_of(datetime.fromisoformat(value))
    raise ValueError(f"Unsupported datetime metadata value: {value!r}")


def build_haystack_filters(filters: RetrievalFilters, *, as_of: datetime) -> dict[str, Any] | None:
    """Translate RetrievalFilters into a Haystack filter dict for PgvectorDocumentStore."""
    conditions: list[dict[str, Any]] = []

    if filters.category_slugs:
        conditions.append(
            {"field": "meta.category", "operator": "in", "value": list(filters.category_slugs)}
        )
    if filters.merchants:
        conditions.append(
            {"field": "meta.merchant", "operator": "in", "value": list(filters.merchants)}
        )
    if filters.channels:
        conditions.append(
            {
                "field": "meta.channel",
                "operator": "in",
                "value": [channel.value for channel in filters.channels],
            }
        )
    if filters.source_types:
        conditions.append(
            {
                "field": "meta.source_type",
                "operator": "in",
                "value": [source.value for source in filters.source_types],
            }
        )
    if filters.currency is not None:
        conditions.append({"field": "meta.currency", "operator": "==", "value": filters.currency})
    if filters.observed_after is not None:
        conditions.append(
            {
                "field": "meta.observed_at",
                "operator": ">=",
                "value": resolve_as_of(filters.observed_after).isoformat(),
            }
        )
    if filters.observed_before is not None:
        conditions.append(
            {
                "field": "meta.observed_at",
                "operator": "<=",
                "value": resolve_as_of(filters.observed_before).isoformat(),
            }
        )

    if not filters.include_expired:
        as_of_iso = resolve_as_of(as_of).isoformat()
        conditions.append(
            {
                "operator": "OR",
                "conditions": [
                    {"field": "meta.valid_from", "operator": "==", "value": None},
                    {"field": "meta.valid_from", "operator": "<=", "value": as_of_iso},
                ],
            }
        )
        conditions.append(
            {
                "operator": "OR",
                "conditions": [
                    {"field": "meta.valid_to", "operator": "==", "value": None},
                    {"field": "meta.valid_to", "operator": ">=", "value": as_of_iso},
                ],
            }
        )

    if not conditions:
        return None
    return {"operator": "AND", "conditions": conditions}


def passes_filters(
    meta: Mapping[str, Any],
    filters: RetrievalFilters,
    *,
    as_of: datetime,
) -> bool:
    """Deterministically verify metadata and temporal validity for a retrieved document."""
    category = meta.get("category") or meta.get("category_slug")
    if filters.category_slugs and category not in filters.category_slugs:
        return False
    if filters.merchants and meta.get("merchant") not in filters.merchants:
        return False
    if filters.channels and meta.get("channel") not in {c.value for c in filters.channels}:
        return False
    if filters.source_types and meta.get("source_type") not in {
        s.value for s in filters.source_types
    }:
        return False
    if filters.currency is not None and meta.get("currency") != filters.currency:
        return False

    observed_at = parse_iso_datetime(meta.get("observed_at"))
    if filters.observed_after is not None:
        if observed_at is None or observed_at < resolve_as_of(filters.observed_after):
            return False
    if filters.observed_before is not None:
        if observed_at is None or observed_at > resolve_as_of(filters.observed_before):
            return False

    if not filters.include_expired:
        as_of_utc = resolve_as_of(as_of)
        valid_from = parse_iso_datetime(meta.get("valid_from"))
        if valid_from is not None and valid_from > as_of_utc:
            return False
        valid_to = parse_iso_datetime(meta.get("valid_to"))
        if valid_to is not None and valid_to < as_of_utc:
            return False

    return True
