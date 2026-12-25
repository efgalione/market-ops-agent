"""Canonical entity resolution with deterministic normalization and vector fallback."""

import math
import re
import unicodedata
from collections.abc import Sequence
from typing import Protocol

from market_ops_ingestion.pipelines.exceptions import EntityResolutionError
from market_ops_ingestion.pipelines.models import (
    CanonicalItemRecord,
    ResolutionCandidate,
    ResolutionResult,
    ResolutionStatus,
)

DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001"
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


class TextEmbedder(Protocol):
    """Protocol for dense text embedding generation."""

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        """Return one float vector per input text."""


class CanonicalCatalogProvider(Protocol):
    """Protocol for loading canonical items from PostgreSQL or an in-memory fixture."""

    def list_canonical_items(self) -> list[CanonicalItemRecord]:
        """Return all known canonical items."""


def normalize_item_text(value: str) -> str:
    """Fold accents, lowercase, strip punctuation, and collapse whitespace."""
    decomposed = unicodedata.normalize("NFKD", value)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    collapsed = _NON_ALNUM_RE.sub(" ", ascii_only.lower()).strip()
    return " ".join(collapsed.split())


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    """Compute cosine similarity clamped to [0.0, 1.0]."""
    if len(a) != len(b) or not a:
        raise EntityResolutionError("Embedding vectors must be non-empty and equal length")
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    score = dot / (norm_a * norm_b)
    return max(0.0, min(1.0, score))


class CanonicalEntityResolver:
    """Resolves raw extracted item names to canonical_items without auto-creating rows."""

    def __init__(
        self,
        catalog_provider: CanonicalCatalogProvider,
        embedder: TextEmbedder | None = None,
        *,
        min_similarity: float = 0.80,
        max_candidates: int = 3,
    ) -> None:
        if not 0.0 <= min_similarity <= 1.0:
            raise ValueError("min_similarity must be between 0.0 and 1.0")
        self._catalog_provider = catalog_provider
        self._embedder = embedder
        self._min_similarity = min_similarity
        self._max_candidates = max_candidates
        self._catalog_cache: list[CanonicalItemRecord] | None = None
        self._canonical_vectors: list[list[float]] | None = None

    def _load_catalog(self) -> list[CanonicalItemRecord]:
        if self._catalog_cache is None:
            self._catalog_cache = self._catalog_provider.list_canonical_items()
        return self._catalog_cache

    def _ensure_canonical_vectors(self, items: list[CanonicalItemRecord]) -> list[list[float]]:
        if self._embedder is None:
            raise EntityResolutionError("TextEmbedder is required for vector similarity fallback")
        if self._canonical_vectors is None:
            names = [item.canonical_name for item in items]
            self._canonical_vectors = self._embedder.embed_texts(names)
        return self._canonical_vectors

    def resolve(self, raw_item_name: str) -> ResolutionResult:
        """Resolve a raw item name via exact normalized match first, then embedding similarity."""
        catalog = self._load_catalog()
        if not catalog:
            return ResolutionResult(
                raw_item_name=raw_item_name,
                status=ResolutionStatus.UNRESOLVED,
                similarity=0.0,
            )

        normalized_query = normalize_item_text(raw_item_name)
        for item in catalog:
            if normalize_item_text(item.canonical_name) == normalized_query:
                return ResolutionResult(
                    raw_item_name=raw_item_name,
                    status=ResolutionStatus.MATCHED,
                    canonical_item_id=item.id,
                    canonical_name=item.canonical_name,
                    category_slug=item.category_slug,
                    match_method="exact_normalized",
                    similarity=1.0,
                )

        if self._embedder is None:
            return ResolutionResult(
                raw_item_name=raw_item_name,
                status=ResolutionStatus.UNRESOLVED,
                similarity=0.0,
            )

        canonical_vectors = self._ensure_canonical_vectors(catalog)
        query_vector = self._embedder.embed_texts([raw_item_name])[0]

        scored: list[ResolutionCandidate] = []
        for item, vec in zip(catalog, canonical_vectors, strict=True):
            sim = cosine_similarity(query_vector, vec)
            scored.append(
                ResolutionCandidate(
                    canonical_item_id=item.id,
                    canonical_name=item.canonical_name,
                    category_slug=item.category_slug,
                    similarity=sim,
                )
            )
        scored.sort(key=lambda c: c.similarity, reverse=True)
        top_candidates = tuple(scored[: self._max_candidates])
        best = top_candidates[0]

        if best.similarity >= self._min_similarity:
            return ResolutionResult(
                raw_item_name=raw_item_name,
                status=ResolutionStatus.MATCHED,
                canonical_item_id=best.canonical_item_id,
                canonical_name=best.canonical_name,
                category_slug=best.category_slug,
                match_method="embedding_cosine",
                similarity=best.similarity,
                candidates=top_candidates,
            )

        return ResolutionResult(
            raw_item_name=raw_item_name,
            status=ResolutionStatus.UNRESOLVED,
            similarity=best.similarity,
            candidates=top_candidates,
        )
