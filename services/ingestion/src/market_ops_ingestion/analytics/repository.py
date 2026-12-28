"""Repository protocol and implementations for deterministic analytics."""

from datetime import datetime
from typing import Protocol
from uuid import UUID

import psycopg

from market_ops_ingestion.analytics.exceptions import RepositoryUnavailableError
from market_ops_ingestion.analytics.models import CanonicalItemRecord, ObservationRecord
from market_ops_ingestion.pricing.models import Unit


class AnalyticsRepositoryProtocol(Protocol):
    """Protocol decoupling deterministic analytics from SQL storage."""

    def get_canonical_item(
        self,
        *,
        canonical_item_id: UUID | None = None,
        canonical_name: str | None = None,
    ) -> CanonicalItemRecord | None:
        """Resolve a canonical item by UUID or case-insensitive canonical_name."""

    def list_price_observations(
        self,
        *,
        canonical_item_id: UUID,
        since: datetime,
        until: datetime,
        merchant: str | None = None,
        currency: str | None = None,
    ) -> list[ObservationRecord]:
        """Return observations for an item within [since, until]."""


class InMemoryAnalyticsRepository:
    """In-memory repository for deterministic unit and API tests."""

    def __init__(
        self,
        *,
        items: list[CanonicalItemRecord] | None = None,
        observations: list[ObservationRecord] | None = None,
    ) -> None:
        self._items = list(items or [])
        self._observations = list(observations or [])

    def get_canonical_item(
        self,
        *,
        canonical_item_id: UUID | None = None,
        canonical_name: str | None = None,
    ) -> CanonicalItemRecord | None:
        if canonical_item_id is not None:
            for item in self._items:
                if item.id == canonical_item_id:
                    return item
            return None
        if canonical_name is not None:
            target = canonical_name.strip().casefold()
            for item in self._items:
                if item.canonical_name.strip().casefold() == target:
                    return item
        return None

    def list_price_observations(
        self,
        *,
        canonical_item_id: UUID,
        since: datetime,
        until: datetime,
        merchant: str | None = None,
        currency: str | None = None,
    ) -> list[ObservationRecord]:
        merchant_norm = merchant.strip().casefold() if merchant else None
        results: list[ObservationRecord] = []
        for obs in self._observations:
            if obs.canonical_item_id != canonical_item_id:
                continue
            if obs.source_provider == "cambio_uruguay_sipc" and (
                obs.freshness != "fresh" or obs.source_verdict != "ok"
            ):
                continue
            if obs.observed_at < since or obs.observed_at > until:
                continue
            if merchant_norm is not None and obs.merchant.strip().casefold() != merchant_norm:
                continue
            if currency is not None and obs.currency != currency:
                continue
            results.append(obs)
        return sorted(results, key=lambda row: (row.observed_at, str(row.id)))


class PsycopgAnalyticsRepository:
    """PostgreSQL implementation of AnalyticsRepositoryProtocol using psycopg."""

    def __init__(self, dsn: str) -> None:
        if not dsn or not dsn.strip():
            raise ValueError("dsn must be a non-empty PostgreSQL connection string")
        self._dsn = dsn

    def get_canonical_item(
        self,
        *,
        canonical_item_id: UUID | None = None,
        canonical_name: str | None = None,
    ) -> CanonicalItemRecord | None:
        if canonical_item_id is None and (canonical_name is None or not canonical_name.strip()):
            return None

        sql = """
            SELECT ci.id, ci.canonical_name, c.slug, ci.default_unit, ci.expected_cadence_days
            FROM canonical_items ci
            JOIN categories c ON c.id = ci.category_id
        """
        if canonical_item_id is not None:
            sql += " WHERE ci.id = %s LIMIT 1"
            params: tuple[object, ...] = (canonical_item_id,)
        else:
            sql += " WHERE lower(trim(ci.canonical_name)) = lower(trim(%s)) LIMIT 1"
            params = (canonical_name,)

        try:
            with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
                cur.execute(sql, params)
                row = cur.fetchone()
        except psycopg.Error as exc:
            raise RepositoryUnavailableError(f"database query failed: {exc}") from exc

        if row is None:
            return None
        return CanonicalItemRecord(
            id=row[0],
            canonical_name=row[1],
            category_slug=row[2],
            default_unit=Unit(row[3]),
            expected_cadence_days=row[4] if len(row) > 4 else None,
        )

    def list_price_observations(
        self,
        *,
        canonical_item_id: UUID,
        since: datetime,
        until: datetime,
        merchant: str | None = None,
        currency: str | None = None,
    ) -> list[ObservationRecord]:
        clauses = [
            "canonical_item_id = %s",
            "observed_at >= %s",
            "observed_at <= %s",
        ]
        params: list[object] = [canonical_item_id, since, until]
        if merchant is not None:
            clauses.append("lower(trim(merchant)) = lower(trim(%s))")
            params.append(merchant)
        if currency is not None:
            clauses.append("currency = %s")
            params.append(currency)

        sql = f"""
            SELECT id, canonical_item_id, merchant, channel, observed_at,
                   currency, total_price, quantity, unit, source_type,
                   valid_from, valid_to, source_provider, freshness, source_verdict
            FROM price_observations
            WHERE {" AND ".join(clauses)}
              AND (
                  source_provider IS DISTINCT FROM 'cambio_uruguay_sipc'
                  OR (freshness = 'fresh' AND source_verdict = 'ok')
              )
            ORDER BY observed_at ASC, id ASC
        """
        try:
            with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
                cur.execute(sql, tuple(params))
                rows = cur.fetchall()
        except psycopg.Error as exc:
            raise RepositoryUnavailableError(f"database query failed: {exc}") from exc

        return [
            ObservationRecord(
                id=row[0],
                canonical_item_id=row[1],
                merchant=row[2],
                channel=row[3],
                observed_at=row[4],
                currency=row[5],
                total_price=row[6],
                quantity=row[7],
                unit=Unit(row[8]),
                source_type=row[9],
                valid_from=row[10],
                valid_to=row[11],
                source_provider=row[12],
                freshness=row[13],
                source_verdict=row[14],
            )
            for row in rows
        ]
