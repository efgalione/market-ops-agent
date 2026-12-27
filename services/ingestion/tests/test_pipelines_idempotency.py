"""Offline unit tests for Phase 4 idempotent re-ingestion and content hashing."""

import json
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from haystack import Document
from haystack.document_stores.types import DuplicatePolicy

from market_ops_ingestion.pipelines import (
    CanonicalEntityResolver,
    CanonicalItemRecord,
    ExtractedLineItem,
    ExtractedReceipt,
    IngestedObservation,
    IngestionPipeline,
    ReceiptExtractor,
)
from market_ops_ingestion.pipelines.pipeline import compute_observation_content_hash
from market_ops_ingestion.pricing import Unit

DET_ID = uuid4()


class _StubExtractorLLM:
    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)

    def generate(self, prompt: str, *, model_name: str) -> str:
        return self._responses.pop(0)


class _StubCatalogProvider:
    def __init__(self, items: list[CanonicalItemRecord]) -> None:
        self._items = items

    def list_canonical_items(self) -> list[CanonicalItemRecord]:
        return list(self._items)


class _CountingEmbedder:
    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        self.calls.append(list(texts))
        return [[0.95, 0.05, 0.0, 0.0] for _ in texts]


class _DeduplicatingObservationRepository:
    def __init__(self) -> None:
        self.saved: list[IngestedObservation] = []
        self._seen_hashes: set[str] = set()

    def save_observations(self, observations: Sequence[IngestedObservation]) -> list[UUID]:
        inserted: list[UUID] = []
        for obs in observations:
            if obs.content_hash is not None and obs.content_hash in self._seen_hashes:
                continue
            if obs.content_hash is not None:
                self._seen_hashes.add(obs.content_hash)
            self.saved.append(obs)
            inserted.append(obs.observation_id)
        return inserted


class _RecordingDocumentStore:
    def __init__(self) -> None:
        self.documents: list[Document] = []
        self.policies: list[DuplicatePolicy] = []

    def write_documents(
        self,
        documents: list[Document],
        policy: DuplicatePolicy = DuplicatePolicy.NONE,
    ) -> int:
        self.policies.append(policy)
        existing_ids = {d.id for d in self.documents}
        written = 0
        for doc in documents:
            if policy is DuplicatePolicy.SKIP and doc.id in existing_ids:
                continue
            self.documents.append(doc)
            existing_ids.add(doc.id)
            written += 1
        return written


def test_compute_observation_content_hash_is_deterministic_and_sensitive() -> None:
    item = ExtractedLineItem(
        raw_item_name="  OMO  LIQ MATIC 3L ",
        total_price=Decimal("579.00"),
        quantity=Decimal("3"),
        unit=Unit.L,
    )
    receipt_a = ExtractedReceipt(
        merchant="Tienda Inglesa ",
        observed_at=datetime(2026, 12, 20, 14, 30, tzinfo=UTC),
        currency="UYU",
        items=(item,),
    )
    receipt_b = ExtractedReceipt(
        merchant="tienda inglesa",
        observed_at=datetime(2026, 12, 20, 14, 30, tzinfo=UTC),
        currency="UYU",
        items=(
            ExtractedLineItem(
                raw_item_name="omo liq matic 3l",
                total_price=Decimal("579.0"),
                quantity=Decimal("3.00"),
                unit=Unit.L,
            ),
        ),
    )

    hash_a = compute_observation_content_hash(receipt_a, item, line_index=0)
    hash_b = compute_observation_content_hash(receipt_b, receipt_b.items[0], line_index=0)
    hash_line1 = compute_observation_content_hash(receipt_a, item, line_index=1)

    assert len(hash_a) == 64
    assert hash_a == hash_b
    assert hash_a != hash_line1


def test_reingesting_same_receipt_skips_duplicates_and_avoids_reembedding() -> None:
    llm_payload = json.dumps(
        {
            "merchant": "Tienda Inglesa",
            "channel": "in_store",
            "observed_at": "2026-12-20T14:30:00Z",
            "currency": "UYU",
            "source_type": "receipt",
            "items": [
                {
                    "raw_item_name": "Liquid Laundry Detergent 3L",
                    "total_price": "579.00",
                    "quantity": "3",
                    "unit": "l",
                }
            ],
        }
    )
    catalog = [
        CanonicalItemRecord(
            id=DET_ID,
            canonical_name="Liquid Laundry Detergent 3L",
            category_slug="drogueria",
            default_unit=Unit.L,
        )
    ]
    repo = _DeduplicatingObservationRepository()
    doc_store = _RecordingDocumentStore()
    embedder = _CountingEmbedder()
    pipeline = IngestionPipeline(
        extractor=ReceiptExtractor(_StubExtractorLLM([llm_payload, llm_payload])),
        resolver=CanonicalEntityResolver(_StubCatalogProvider(catalog), embedder),
        embedder=embedder,
        repository=repo,
        document_store=doc_store,
    )

    first = pipeline.ingest_text("receipt text 1")
    second = pipeline.ingest_text("receipt text 1")

    assert len(first.ingested) == 1
    assert first.skipped_duplicates == 0
    assert len(first.indexed_document_ids) == 1
    expected_doc_id = str(uuid5(NAMESPACE_URL, first.ingested[0].content_hash or ""))
    assert first.indexed_document_ids[0] == expected_doc_id
    assert doc_store.policies == [DuplicatePolicy.SKIP]
    assert len(embedder.calls) == 1

    assert len(second.ingested) == 0
    assert second.skipped_duplicates == 1
    assert second.indexed_document_ids == ()
    assert len(repo.saved) == 1
    assert len(doc_store.documents) == 1
    assert len(embedder.calls) == 1
