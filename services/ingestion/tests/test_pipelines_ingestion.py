"""Offline unit tests for entity resolution and the Haystack ingestion pipeline."""

import json
from collections.abc import Sequence
from decimal import Decimal
from pathlib import Path
from uuid import UUID, uuid4

from haystack import Document
from haystack.document_stores.types import DuplicatePolicy

from market_ops_ingestion.pipelines import (
    PROMPT_VERSION,
    CanonicalEntityResolver,
    CanonicalItemRecord,
    IngestedObservation,
    IngestionPipeline,
    ReceiptExtractor,
    ResolutionStatus,
)
from market_ops_ingestion.pricing import Unit

FIXTURES_DIR = Path(__file__).parent / "fixtures"

DET_ID = uuid4()
MILK_ID = uuid4()
SOAP_ID = uuid4()


class _StubExtractorLLM:
    """Minimal scripted LLM stub for pipeline tests."""

    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)

    def generate(self, prompt: str, *, model_name: str) -> str:
        return self._responses.pop(0)


class StubCatalogProvider:
    """In-memory canonical_items catalog for offline tests."""

    def __init__(self, items: list[CanonicalItemRecord]) -> None:
        self._items = items

    def list_canonical_items(self) -> list[CanonicalItemRecord]:
        return list(self._items)


class StubEmbedder:
    """Deterministic keyword-projection embedder returning 4D unit-like vectors."""

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            tokens = set(text.lower().split())
            if tokens & {"omo", "detergent", "jabon"}:
                vectors.append([0.95, 0.05, 0.0, 0.0])
            elif tokens & {"leche", "milk"}:
                vectors.append([0.05, 0.95, 0.0, 0.0])
            elif tokens & {"dove", "soap"}:
                vectors.append([0.0, 0.05, 0.95, 0.0])
            else:
                vectors.append([0.0, 0.0, 0.0, 1.0])
        return vectors


class InMemoryObservationRepository:
    """Records persisted IngestedObservation rows."""

    def __init__(self) -> None:
        self.saved: list[IngestedObservation] = []

    def save_observations(self, observations: Sequence[IngestedObservation]) -> list[UUID]:
        self.saved.extend(observations)
        return [obs.observation_id for obs in observations]


class InMemoryDocumentStore:
    """Records written Haystack Documents without requiring PostgreSQL."""

    def __init__(self) -> None:
        self.documents: list[Document] = []
        self.last_policy: DuplicatePolicy | None = None

    def write_documents(
        self,
        documents: list[Document],
        policy: DuplicatePolicy = DuplicatePolicy.NONE,
    ) -> int:
        self.last_policy = policy
        self.documents.extend(documents)
        return len(documents)


def _sample_catalog() -> list[CanonicalItemRecord]:
    return [
        CanonicalItemRecord(
            id=DET_ID,
            canonical_name="Liquid Laundry Detergent 3L",
            category_slug="drogueria",
            default_unit=Unit.L,
        ),
        CanonicalItemRecord(
            id=MILK_ID,
            canonical_name="Whole Milk UHT 1L",
            category_slug="alimento",
            default_unit=Unit.L,
        ),
        CanonicalItemRecord(
            id=SOAP_ID,
            canonical_name="Dove Liquid Soap 900ml",
            category_slug="cuidado_personal",
            default_unit=Unit.ML,
        ),
    ]


def test_entity_resolver_exact_normalized_and_embedding_fallback() -> None:
    resolver = CanonicalEntityResolver(
        StubCatalogProvider(_sample_catalog()),
        StubEmbedder(),
        min_similarity=0.80,
    )

    exact = resolver.resolve("  whole  milk uht 1l ")
    assert exact.status is ResolutionStatus.MATCHED
    assert exact.canonical_item_id == MILK_ID
    assert exact.match_method == "exact_normalized"
    assert exact.similarity == 1.0

    semantic = resolver.resolve("OMO LIQ MATIC 3L")
    assert semantic.status is ResolutionStatus.MATCHED
    assert semantic.canonical_item_id == DET_ID
    assert semantic.match_method == "embedding_cosine"
    assert semantic.similarity >= 0.80

    unknown = resolver.resolve("ITEM DESCONOCIDO PROMO NAVIDAD")
    assert unknown.status is ResolutionStatus.UNRESOLVED
    assert unknown.canonical_item_id is None
    assert len(unknown.candidates) > 0


def test_ingestion_pipeline_persists_matched_and_indexes_haystack_docs() -> None:
    raw_receipt = (FIXTURES_DIR / "sample_receipt_uy.txt").read_text(encoding="utf-8")
    llm_payload = json.dumps(
        {
            "merchant": "Tienda Inglesa",
            "channel": "in_store",
            "observed_at": "2026-12-20T14:30:00Z",
            "currency": "UYU",
            "source_type": "receipt",
            "items": [
                {
                    "raw_item_name": "OMO LIQ MATIC 3L",
                    "total_price": "579.00",
                    "quantity": "3",
                    "unit": "l",
                },
                {
                    "raw_item_name": "ITEM DESCONOCIDO PROMO NAVIDAD",
                    "total_price": "299.00",
                    "quantity": "1",
                    "unit": "unit",
                },
            ],
        }
    )

    repo = InMemoryObservationRepository()
    doc_store = InMemoryDocumentStore()
    embedder = StubEmbedder()
    pipeline = IngestionPipeline(
        extractor=ReceiptExtractor(_StubExtractorLLM([llm_payload])),
        resolver=CanonicalEntityResolver(StubCatalogProvider(_sample_catalog()), embedder),
        embedder=embedder,
        repository=repo,
        document_store=doc_store,
    )

    report = pipeline.ingest_text(raw_receipt)

    assert len(report.ingested) == 1
    assert len(report.unresolved_items) == 1
    assert report.unresolved_items[0].raw_item_name == "ITEM DESCONOCIDO PROMO NAVIDAD"

    obs = report.ingested[0]
    assert obs.canonical_item_id == DET_ID
    assert obs.normalized_price.unit_price == Decimal("193.0000")
    assert obs.normalized_price.canonical_unit == Unit.L

    assert len(repo.saved) == 1
    assert len(doc_store.documents) == 1
    doc = doc_store.documents[0]
    assert doc.meta["canonical_item_id"] == str(DET_ID)
    assert doc.meta["category"] == "drogueria"
    assert doc.meta["merchant"] == "Tienda Inglesa"
    assert doc.meta["unit_price"] == "193.0000"
    assert doc.meta["canonical_unit"] == "l"
    assert doc.meta["prompt_version"] == PROMPT_VERSION
    assert doc.embedding is not None and len(doc.embedding) == 4
