"""Repository protocol and implementations for household preference memory."""

from datetime import UTC, datetime
from typing import Protocol
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from market_ops_ingestion.analytics.exceptions import (
    ItemNotFoundError,
    RepositoryUnavailableError,
)
from market_ops_ingestion.preferences.models import (
    HouseholdPreference,
    PreferenceListResult,
    PreferenceQuery,
    PreferenceUpsertRequest,
)


class PreferenceRepositoryProtocol(Protocol):
    """Protocol decoupling preference memory from SQL storage."""

    def list_preferences(self, query: PreferenceQuery) -> PreferenceListResult:
        """Return bounded household preferences matching optional filters."""

    def upsert_preference(self, request: PreferenceUpsertRequest) -> HouseholdPreference:
        """Insert or update a household preference keyed by pref_key."""

    def delete_preference(self, pref_key: str) -> bool:
        """Delete a preference by pref_key; return True if deleted, False if missing."""


class InMemoryPreferenceRepository:
    """In-memory preference repository for offline unit and FastAPI tests."""

    def __init__(self, initial: list[HouseholdPreference] | None = None) -> None:
        self._store: dict[str, HouseholdPreference] = {
            pref.pref_key: pref for pref in (initial or [])
        }

    def list_preferences(self, query: PreferenceQuery) -> PreferenceListResult:
        matches: list[HouseholdPreference] = []
        for pref in self._store.values():
            if query.pref_type is not None and pref.pref_type != query.pref_type:
                continue
            if query.category_slug is not None and pref.category_slug != query.category_slug:
                continue
            if (
                query.canonical_item_id is not None
                and pref.canonical_item_id != query.canonical_item_id
            ):
                continue
            matches.append(pref)

        ordered = sorted(
            matches,
            key=lambda p: (-p.updated_at.timestamp(), p.pref_key),
        )[: query.limit]
        return PreferenceListResult(preferences=tuple(ordered), count=len(ordered))

    def upsert_preference(self, request: PreferenceUpsertRequest) -> HouseholdPreference:
        existing = self._store.get(request.pref_key)
        pref = HouseholdPreference(
            id=existing.id if existing is not None else uuid4(),
            pref_key=request.pref_key,
            pref_type=request.pref_type,
            category_slug=request.category_slug,
            canonical_item_id=request.canonical_item_id,
            pref_value=dict(request.pref_value),
            notes=request.notes,
            updated_at=datetime.now(UTC),
        )
        self._store[request.pref_key] = pref
        return pref

    def delete_preference(self, pref_key: str) -> bool:
        return self._store.pop(pref_key, None) is not None


class PsycopgPreferenceRepository:
    """PostgreSQL implementation of PreferenceRepositoryProtocol."""

    def __init__(self, dsn: str) -> None:
        if not dsn or not dsn.strip():
            raise ValueError("dsn must be a non-empty PostgreSQL connection string")
        self._dsn = dsn

    def list_preferences(self, query: PreferenceQuery) -> PreferenceListResult:
        clauses: list[str] = ["1 = 1"]
        params: list[object] = []
        if query.pref_type is not None:
            clauses.append("hp.pref_type = %s")
            params.append(query.pref_type)
        if query.category_slug is not None:
            clauses.append("c.slug = %s")
            params.append(query.category_slug)
        if query.canonical_item_id is not None:
            clauses.append("hp.canonical_item_id = %s")
            params.append(query.canonical_item_id)
        params.append(query.limit)

        sql = f"""
            SELECT hp.id, hp.pref_key, hp.pref_type, c.slug,
                   hp.canonical_item_id, hp.pref_value, hp.notes, hp.updated_at
            FROM household_preferences hp
            LEFT JOIN categories c ON c.id = hp.category_id
            WHERE {" AND ".join(clauses)}
            ORDER BY hp.updated_at DESC, hp.pref_key ASC
            LIMIT %s
        """
        try:
            with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
                cur.execute(sql, tuple(params))
                rows = cur.fetchall()
        except psycopg.Error as exc:
            raise RepositoryUnavailableError(f"database query failed: {exc}") from exc

        prefs = tuple(
            HouseholdPreference(
                id=row[0],
                pref_key=row[1],
                pref_type=row[2],
                category_slug=row[3],
                canonical_item_id=row[4],
                pref_value=dict(row[5]),
                notes=row[6],
                updated_at=row[7],
            )
            for row in rows
        )
        return PreferenceListResult(preferences=prefs, count=len(prefs))

    def upsert_preference(self, request: PreferenceUpsertRequest) -> HouseholdPreference:
        try:
            with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
                category_id: int | None = None
                if request.category_slug is not None:
                    cur.execute(
                        "SELECT id FROM categories WHERE slug = %s LIMIT 1",
                        (request.category_slug,),
                    )
                    cat_row = cur.fetchone()
                    if cat_row is None:
                        raise ItemNotFoundError(f"category_slug not found: {request.category_slug}")
                    category_id = int(cat_row[0])

                cur.execute(
                    """
                    INSERT INTO household_preferences (
                        pref_key, pref_type, category_id, canonical_item_id,
                        pref_value, notes, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (pref_key) DO UPDATE SET
                        pref_type = EXCLUDED.pref_type,
                        category_id = EXCLUDED.category_id,
                        canonical_item_id = EXCLUDED.canonical_item_id,
                        pref_value = EXCLUDED.pref_value,
                        notes = EXCLUDED.notes,
                        updated_at = NOW()
                    RETURNING id, pref_key, pref_type, canonical_item_id,
                              pref_value, notes, updated_at
                    """,
                    (
                        request.pref_key,
                        request.pref_type,
                        category_id,
                        request.canonical_item_id,
                        Jsonb(request.pref_value),
                        request.notes,
                    ),
                )
                row = cur.fetchone()
                conn.commit()
        except ItemNotFoundError:
            raise
        except psycopg.Error as exc:
            raise RepositoryUnavailableError(f"database write failed: {exc}") from exc

        assert row is not None
        return HouseholdPreference(
            id=row[0],
            pref_key=row[1],
            pref_type=row[2],
            category_slug=request.category_slug,
            canonical_item_id=row[3],
            pref_value=dict(row[4]),
            notes=row[5],
            updated_at=row[6],
        )

    def delete_preference(self, pref_key: str) -> bool:
        try:
            with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM household_preferences WHERE pref_key = %s",
                    (pref_key,),
                )
                deleted = cur.rowcount > 0
                conn.commit()
        except psycopg.Error as exc:
            raise RepositoryUnavailableError(f"database delete failed: {exc}") from exc
        return deleted
