"""Local smoke script for Phase 4 cadence detection, preference memory, and idempotency.

Usage (in-process against deterministic in-memory repositories):
    uv run --directory services/ingestion python examples/phase4_smoke.py

Or against a live FastAPI bridge:
    uv run --directory services/ingestion python examples/phase4_smoke.py --base-url http://127.0.0.1:8000

DB verification (psql):
    docker compose exec postgres psql -U market_ops -d market_ops -c "
        SELECT pref_key, pref_type, pref_value, notes, updated_at
        FROM household_preferences
        ORDER BY updated_at DESC;
    "
    docker compose exec postgres psql -U market_ops -d market_ops -c "
        SELECT ci.canonical_name, po.merchant, po.observed_at, po.total_price,
               po.quantity, po.unit, po.content_hash
        FROM price_observations po
        JOIN canonical_items ci ON ci.id = po.canonical_item_id
        ORDER BY po.observed_at DESC
        LIMIT 20;
    "
"""

import argparse
import json
import os
import sys
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import httpx
from fastapi.testclient import TestClient
from haystack import Document
from haystack.document_stores.types import DuplicatePolicy

from market_ops_ingestion.analytics import (
    CanonicalItemRecord as AnalyticsItemRecord,
)
from market_ops_ingestion.analytics import (
    InMemoryAnalyticsRepository,
    ObservationRecord,
)
from market_ops_ingestion.api import create_app
from market_ops_ingestion.pipelines import (
    CanonicalEntityResolver,
    CanonicalItemRecord,
    IngestedObservation,
    IngestionPipeline,
    ReceiptExtractor,
)
from market_ops_ingestion.preferences import InMemoryPreferenceRepository
from market_ops_ingestion.pricing import Unit

_USE_COLOR = sys.stdout.isatty() and not os.getenv("NO_COLOR")


def _c(code: str, text: str) -> str:
    return f"\033[{code}m{text}\033[0m" if _USE_COLOR else text


def _header(title: str, ok: bool = True) -> None:
    badge = _c("1;32", "[OK]") if ok else _c("1;31", "[ERR]")
    print(f"\n{badge} {_c('1;36', title)}")


def _kv(key: str, value: object) -> None:
    print(f"  {_c('2', f'{key}:')} {value}")


class _SmokeLLM:
    def __init__(self, payload: str) -> None:
        self._payload = payload

    def generate(self, prompt: str, *, model_name: str) -> str:
        return self._payload


class _SmokeCatalog:
    def __init__(self, items: list[CanonicalItemRecord]) -> None:
        self._items = items

    def list_canonical_items(self) -> list[CanonicalItemRecord]:
        return list(self._items)


class _SmokeEmbedder:
    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        return [[1.0, 0.0, 0.0, 0.0] for _ in texts]


class _SmokeObsRepo:
    def __init__(self) -> None:
        self._hashes: set[str] = set()

    def save_observations(self, observations: Sequence[IngestedObservation]) -> list[UUID]:
        inserted: list[UUID] = []
        for obs in observations:
            if obs.content_hash and obs.content_hash in self._hashes:
                continue
            if obs.content_hash:
                self._hashes.add(obs.content_hash)
            inserted.append(obs.observation_id)
        return inserted


class _SmokeDocStore:
    def write_documents(
        self,
        documents: list[Document],
        policy: DuplicatePolicy = DuplicatePolicy.NONE,
    ) -> int:
        return len(documents)


def _run_idempotency_smoke() -> None:
    item_id = uuid4()
    payload = json.dumps(
        {
            "merchant": "Tienda Inglesa",
            "channel": "in_store",
            "observed_at": "2026-12-20T14:30:00Z",
            "currency": "UYU",
            "source_type": "receipt",
            "items": [
                {
                    "raw_item_name": "Whole Milk UHT",
                    "total_price": "55.00",
                    "quantity": "1",
                    "unit": "l",
                }
            ],
        }
    )
    catalog = [
        CanonicalItemRecord(
            id=item_id,
            canonical_name="Whole Milk UHT",
            category_slug="alimento",
            default_unit=Unit.L,
        )
    ]
    embedder = _SmokeEmbedder()
    pipeline = IngestionPipeline(
        extractor=ReceiptExtractor(_SmokeLLM(payload)),
        resolver=CanonicalEntityResolver(_SmokeCatalog(catalog), embedder),
        embedder=embedder,
        repository=_SmokeObsRepo(),
        document_store=_SmokeDocStore(),
    )

    first = pipeline.ingest_text("milk receipt")
    second = pipeline.ingest_text("milk receipt")
    _header("1. Idempotent Re-ingestion", len(second.ingested) == 0)
    _kv("first_run_ingested", len(first.ingested))
    _kv("second_run_ingested", len(second.ingested))
    _kv("second_run_skipped_duplicates", second.skipped_duplicates)


def _run_api_smoke(client: httpx.Client | TestClient) -> None:
    cadence = client.post(
        "/v1/analytics/cadence",
        json={"canonical_name": "Whole Milk UHT", "as_of": "2026-12-27T12:00:00Z"},
    )
    _header("2. POST /v1/analytics/cadence", cadence.is_success)
    if cadence.is_success:
        data = cadence.json()
        _kv("classification", data["classification"])
        _kv("effective_cadence_days", data["effective_cadence_days"])
        _kv("is_due_soon", data["is_due_soon"])

    upsert = client.post(
        "/v1/preferences",
        json={
            "pref_key": "smoke.prefer.ti",
            "pref_type": "preferred_merchant",
            "pref_value": {"merchant": "Tienda Inglesa"},
            "notes": "Phase 4 smoke preference",
        },
    )
    _header("3. POST /v1/preferences", upsert.is_success)
    if upsert.is_success:
        _kv("pref_key", upsert.json()["pref_key"])

    listed = client.get("/v1/preferences", params={"limit": 10})
    _header("4. GET /v1/preferences", listed.is_success)
    if listed.is_success:
        _kv("count", listed.json()["count"])

    deleted = client.delete("/v1/preferences/smoke.prefer.ti")
    _header("5. DELETE /v1/preferences/smoke.prefer.ti", deleted.is_success)
    if deleted.is_success:
        _kv("deleted", deleted.json()["deleted"])


def main() -> None:
    parser = argparse.ArgumentParser(description="Phase 4 smoke test")
    parser.add_argument("--base-url", default=None, help="Live FastAPI bridge URL")
    args = parser.parse_args()

    print(_c("1;35", "=== Market Ops Phase 4 Smoke Test ==="))
    _run_idempotency_smoke()

    if args.base_url:
        with httpx.Client(base_url=args.base_url, timeout=10.0) as client:
            _run_api_smoke(client)
    else:
        item_id = uuid4()
        base = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
        analytics_repo = InMemoryAnalyticsRepository(
            items=[
                AnalyticsItemRecord(
                    id=item_id,
                    canonical_name="Whole Milk UHT",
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
                    observed_at=base + timedelta(days=offset),
                    currency="UYU",
                    total_price=Decimal("55.00"),
                    quantity=Decimal("1"),
                    unit=Unit.L,
                    source_type="receipt",
                )
                for offset in (0, 7, 14, 21)
            ],
        )
        app = create_app(
            analytics_repository=analytics_repo,
            preference_repository=InMemoryPreferenceRepository(),
        )
        with TestClient(app) as client:
            _run_api_smoke(client)


if __name__ == "__main__":
    main()
