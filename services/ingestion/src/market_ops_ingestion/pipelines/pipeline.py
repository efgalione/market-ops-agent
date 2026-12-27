"""Haystack ingestion pipeline wiring extraction, resolution, unit math, and indexing."""

import hashlib
import json
from collections.abc import Sequence
from datetime import UTC
from typing import Protocol
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from haystack import Document
from haystack.document_stores.types import DuplicatePolicy

from market_ops_ingestion.pipelines.extractor import ReceiptExtractor
from market_ops_ingestion.pipelines.models import (
    ExtractedLineItem,
    ExtractedReceipt,
    IngestedObservation,
    IngestionReport,
    ResolutionResult,
    ResolutionStatus,
)
from market_ops_ingestion.pipelines.resolver import CanonicalEntityResolver, TextEmbedder
from market_ops_ingestion.pricing import PriceInput, normalize_unit_price


class ObservationRepository(Protocol):
    """Protocol for persisting validated price observations."""

    def save_observations(self, observations: Sequence[IngestedObservation]) -> list[UUID]:
        """Persist observations and return stored observation UUIDs."""


class DocumentStoreWriter(Protocol):
    """Protocol matching Haystack PgvectorDocumentStore.write_documents."""

    def write_documents(
        self,
        documents: list[Document],
        policy: DuplicatePolicy = DuplicatePolicy.NONE,
    ) -> int:
        """Write embedded Haystack Documents into the store."""


def build_observation_document_text(
    observation: IngestedObservation,
    raw_item_name: str,
) -> str:
    """Build canonicalized text content for dense + lexical indexing."""
    parts = [
        f"item: {observation.canonical_name}",
        f"raw: {raw_item_name}",
        f"category: {observation.category_slug}",
        f"merchant: {observation.merchant}",
        f"channel: {observation.channel.value}",
        (
            f"unit_price: {observation.normalized_price.unit_price} "
            f"{observation.currency}/{observation.normalized_price.canonical_unit.value}"
        ),
    ]
    if observation.notes:
        parts.append(f"notes: {observation.notes}")
    return " | ".join(parts)


def compute_observation_content_hash(
    receipt: ExtractedReceipt,
    item: ExtractedLineItem,
    *,
    line_index: int,
) -> str:
    """Compute a deterministic SHA-256 content hash for idempotent observation ingestion."""
    observed_utc = (
        receipt.observed_at.replace(tzinfo=UTC)
        if receipt.observed_at.tzinfo is None
        else receipt.observed_at.astimezone(UTC)
    )
    payload = {
        "merchant": receipt.merchant.strip().casefold(),
        "channel": receipt.channel.value,
        "observed_at": observed_utc.isoformat(),
        "currency": receipt.currency,
        "total_price": format(item.total_price.normalize(), "f"),
        "quantity": format(item.quantity.normalize(), "f"),
        "unit": item.unit.value,
        "raw_item_name": " ".join(item.raw_item_name.strip().casefold().split()),
        "line_index": line_index,
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def build_haystack_document(
    observation: IngestedObservation,
    *,
    raw_item_name: str,
    embedding: list[float],
) -> Document:
    """Construct a Haystack Document with structured metadata for Phase 2B filtering."""
    doc_id = (
        str(uuid5(NAMESPACE_URL, observation.content_hash))
        if observation.content_hash is not None
        else str(observation.observation_id)
    )
    meta: dict[str, object] = {
        "observation_id": str(observation.observation_id),
        "canonical_item_id": str(observation.canonical_item_id),
        "canonical_name": observation.canonical_name,
        "category": observation.category_slug,
        "merchant": observation.merchant,
        "channel": observation.channel.value,
        "observed_at": observation.observed_at.isoformat(),
        "valid_from": observation.valid_from.isoformat() if observation.valid_from else None,
        "valid_to": observation.valid_to.isoformat() if observation.valid_to else None,
        "source_type": observation.source_type.value,
        "currency": observation.currency,
        "unit_price": str(observation.normalized_price.unit_price),
        "canonical_unit": observation.normalized_price.canonical_unit.value,
        "prompt_version": observation.prompt_version,
        "content_hash": observation.content_hash,
    }
    return Document(
        id=doc_id,
        content=build_observation_document_text(observation, raw_item_name),
        meta=meta,
        embedding=embedding,
    )


def _to_ingested_observation(
    receipt: ExtractedReceipt,
    item: ExtractedLineItem,
    resolution: ResolutionResult,
    *,
    prompt_version: str,
    line_index: int,
) -> IngestedObservation:
    """Validate deterministic unit math via Phase 1B before persistence."""
    assert resolution.canonical_item_id is not None
    assert resolution.canonical_name is not None
    assert resolution.category_slug is not None

    normalized = normalize_unit_price(
        PriceInput(
            total_price=item.total_price,
            quantity=item.quantity,
            unit=item.unit,
            currency=receipt.currency,
            pack_size=item.pack_size,
        )
    )
    return IngestedObservation(
        observation_id=uuid4(),
        canonical_item_id=resolution.canonical_item_id,
        canonical_name=resolution.canonical_name,
        category_slug=resolution.category_slug,
        merchant=receipt.merchant,
        channel=receipt.channel,
        observed_at=receipt.observed_at,
        currency=receipt.currency,
        total_price=item.total_price,
        quantity=item.quantity,
        unit=item.unit,
        source_type=receipt.source_type,
        valid_from=item.valid_from,
        valid_to=item.valid_to,
        notes=item.notes,
        normalized_price=normalized,
        prompt_version=prompt_version,
        content_hash=compute_observation_content_hash(receipt, item, line_index=line_index),
    )


class IngestionPipeline:
    """Coordinates extraction, entity resolution, unit math, DB write, and vector indexing."""

    def __init__(
        self,
        *,
        extractor: ReceiptExtractor,
        resolver: CanonicalEntityResolver,
        embedder: TextEmbedder,
        repository: ObservationRepository,
        document_store: DocumentStoreWriter,
    ) -> None:
        self._extractor = extractor
        self._resolver = resolver
        self._embedder = embedder
        self._repository = repository
        self._document_store = document_store

    def ingest_text(self, raw_text: str) -> IngestionReport:
        """Run the full Phase 2A pipeline on raw receipt or promotional text."""
        extraction = self._extractor.extract(raw_text)
        receipt = extraction.receipt

        matched_pairs: list[tuple[IngestedObservation, str]] = []
        unresolved: list[ResolutionResult] = []

        for line_index, item in enumerate(receipt.items):
            resolution = self._resolver.resolve(item.raw_item_name)
            if resolution.status is ResolutionStatus.UNRESOLVED:
                unresolved.append(resolution)
                continue
            observation = _to_ingested_observation(
                receipt,
                item,
                resolution,
                prompt_version=extraction.prompt_version,
                line_index=line_index,
            )
            matched_pairs.append((observation, item.raw_item_name))

        if not matched_pairs:
            return IngestionReport(
                extraction=extraction,
                ingested=(),
                unresolved_items=tuple(unresolved),
                indexed_document_ids=(),
                skipped_duplicates=0,
            )

        observations = [obs for obs, _ in matched_pairs]
        saved_ids = set(self._repository.save_observations(observations))
        new_pairs = [
            (obs, raw_name) for obs, raw_name in matched_pairs if obs.observation_id in saved_ids
        ]
        skipped_duplicates = len(matched_pairs) - len(new_pairs)

        if not new_pairs:
            return IngestionReport(
                extraction=extraction,
                ingested=(),
                unresolved_items=tuple(unresolved),
                indexed_document_ids=(),
                skipped_duplicates=skipped_duplicates,
            )

        texts = [build_observation_document_text(obs, raw_name) for obs, raw_name in new_pairs]
        embeddings = self._embedder.embed_texts(texts)

        documents = [
            build_haystack_document(obs, raw_item_name=raw_name, embedding=emb)
            for (obs, raw_name), emb in zip(new_pairs, embeddings, strict=True)
        ]
        self._document_store.write_documents(documents, policy=DuplicatePolicy.SKIP)

        return IngestionReport(
            extraction=extraction,
            ingested=tuple(obs for obs, _ in new_pairs),
            unresolved_items=tuple(unresolved),
            indexed_document_ids=tuple(doc.id for doc in documents),
            skipped_duplicates=skipped_duplicates,
        )
