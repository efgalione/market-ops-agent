"""Phase 2A Haystack ingestion, structured extraction, and entity resolution."""

from market_ops_ingestion.pipelines.adapters import (
    GeminiExtractorLLM,
    GeminiTextEmbedder,
    PostgresCatalogProvider,
    PostgresObservationRepository,
    create_pgvector_document_store,
)
from market_ops_ingestion.pipelines.exceptions import (
    EntityResolutionError,
    ExtractionValidationError,
    IngestionError,
)
from market_ops_ingestion.pipelines.extractor import (
    DEFAULT_EXTRACTION_MODEL,
    ExtractorLLM,
    ReceiptExtractor,
)
from market_ops_ingestion.pipelines.models import (
    CanonicalItemRecord,
    Channel,
    ExtractedLineItem,
    ExtractedReceipt,
    ExtractionResult,
    IngestedObservation,
    IngestionReport,
    ResolutionCandidate,
    ResolutionResult,
    ResolutionStatus,
    SourceType,
)
from market_ops_ingestion.pipelines.pipeline import (
    DocumentStoreWriter,
    IngestionPipeline,
    ObservationRepository,
    build_haystack_document,
    build_observation_document_text,
)
from market_ops_ingestion.pipelines.prompts import (
    EXTRACTION_PROMPT_V1,
    PROMPT_VERSION,
    build_extraction_prompt,
)
from market_ops_ingestion.pipelines.resolver import (
    DEFAULT_EMBEDDING_MODEL,
    CanonicalCatalogProvider,
    CanonicalEntityResolver,
    TextEmbedder,
    normalize_item_text,
)

__all__ = [
    "CanonicalCatalogProvider",
    "CanonicalEntityResolver",
    "CanonicalItemRecord",
    "Channel",
    "DEFAULT_EMBEDDING_MODEL",
    "DEFAULT_EXTRACTION_MODEL",
    "DocumentStoreWriter",
    "EntityResolutionError",
    "EXTRACTION_PROMPT_V1",
    "ExtractedLineItem",
    "ExtractedReceipt",
    "ExtractionResult",
    "ExtractionValidationError",
    "ExtractorLLM",
    "GeminiExtractorLLM",
    "GeminiTextEmbedder",
    "IngestedObservation",
    "IngestionError",
    "IngestionPipeline",
    "IngestionReport",
    "ObservationRepository",
    "PROMPT_VERSION",
    "PostgresCatalogProvider",
    "PostgresObservationRepository",
    "ReceiptExtractor",
    "ResolutionCandidate",
    "ResolutionResult",
    "ResolutionStatus",
    "SourceType",
    "TextEmbedder",
    "build_extraction_prompt",
    "build_haystack_document",
    "build_observation_document_text",
    "create_pgvector_document_store",
    "normalize_item_text",
]
