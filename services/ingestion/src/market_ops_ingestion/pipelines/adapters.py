"""Production adapters for Gemini, PostgreSQL, and Haystack PgvectorDocumentStore."""

from collections.abc import Sequence
from uuid import UUID

import httpx
import psycopg
from google import genai
from google.genai import types
from haystack.utils import Secret
from haystack_integrations.document_stores.pgvector import PgvectorDocumentStore

from market_ops_ingestion.pipelines.extractor import DEFAULT_EXTRACTION_MODEL
from market_ops_ingestion.pipelines.models import CanonicalItemRecord, IngestedObservation
from market_ops_ingestion.pipelines.resolver import DEFAULT_EMBEDDING_MODEL
from market_ops_ingestion.pricing.models import Unit


def _build_genai_client(
    api_key: str | None = None, *, timeout_seconds: float = 30.0
) -> genai.Client:
    """Create a GenAI client forcing IPv4 transport and a bounded HTTP timeout."""
    http_client = httpx.Client(
        transport=httpx.HTTPTransport(local_address="0.0.0.0"),
        timeout=timeout_seconds,
    )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(httpx_client=http_client),
    )


class GeminiExtractorLLM:
    """Google GenAI adapter for structured JSON extraction."""

    def __init__(self, *, api_key: str | None = None) -> None:
        self._client = _build_genai_client(api_key)

    def generate(self, prompt: str, *, model_name: str = DEFAULT_EXTRACTION_MODEL) -> str:
        response = self._client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.0,
                response_mime_type="application/json",
            ),
        )
        return response.text or ""


class GeminiTextEmbedder:
    """Google GenAI adapter for dense embeddings using gemini-embedding-001."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model_name: str = DEFAULT_EMBEDDING_MODEL,
        output_dimensionality: int = 768,
    ) -> None:
        self._client = _build_genai_client(api_key)
        self._model_name = model_name
        self._output_dimensionality = output_dimensionality

    @property
    def model_name(self) -> str:
        return self._model_name

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        response = self._client.models.embed_content(
            model=self._model_name,
            contents=list(texts),
            config=types.EmbedContentConfig(output_dimensionality=self._output_dimensionality),
        )
        return [list(item.values) for item in response.embeddings]


class PostgresCatalogProvider:
    """Loads canonical_items joined with categories from PostgreSQL."""

    def __init__(self, dsn: str) -> None:
        self._dsn = dsn

    def list_canonical_items(self) -> list[CanonicalItemRecord]:
        query = """
            SELECT ci.id, ci.canonical_name, c.slug AS category_slug, ci.default_unit
            FROM canonical_items ci
            JOIN categories c ON c.id = ci.category_id
            ORDER BY ci.canonical_name
        """
        with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
            cur.execute(query)
            rows = cur.fetchall()
        return [
            CanonicalItemRecord(
                id=row[0] if isinstance(row[0], UUID) else UUID(str(row[0])),
                canonical_name=row[1],
                category_slug=row[2],
                default_unit=Unit(row[3]),
            )
            for row in rows
        ]


class PostgresObservationRepository:
    """Persists validated IngestedObservation rows into price_observations."""

    def __init__(self, dsn: str) -> None:
        self._dsn = dsn

    def save_observations(self, observations: Sequence[IngestedObservation]) -> list[UUID]:
        if not observations:
            return []
        insert_sql = """
            INSERT INTO price_observations (
                id, canonical_item_id, merchant, channel, observed_at,
                currency, total_price, quantity, unit, source_type,
                valid_from, valid_to, notes, content_hash
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (content_hash) WHERE content_hash IS NOT NULL DO NOTHING
            RETURNING id
        """
        ids: list[UUID] = []
        with psycopg.connect(self._dsn) as conn, conn.cursor() as cur:
            for obs in observations:
                cur.execute(
                    insert_sql,
                    (
                        obs.observation_id,
                        obs.canonical_item_id,
                        obs.merchant,
                        obs.channel.value,
                        obs.observed_at,
                        obs.currency,
                        obs.total_price,
                        obs.quantity,
                        obs.unit.value,
                        obs.source_type.value,
                        obs.valid_from,
                        obs.valid_to,
                        obs.notes,
                        obs.content_hash,
                    ),
                )
                row = cur.fetchone()
                if row is not None:
                    ids.append(row[0])
            conn.commit()
        return ids


def create_pgvector_document_store(
    *,
    connection_string_env_var: str = "DATABASE_URL",
    table_name: str = "haystack_price_documents",
    embedding_dimension: int = 768,
) -> PgvectorDocumentStore:
    """Create a Haystack PgvectorDocumentStore configured with cosine HNSW indexing."""
    return PgvectorDocumentStore(
        connection_string=Secret.from_env_var(connection_string_env_var),
        table_name=table_name,
        embedding_dimension=embedding_dimension,
        vector_function="cosine_similarity",
        search_strategy="hnsw",
        hnsw_recreate_index_if_exists=False,
    )
