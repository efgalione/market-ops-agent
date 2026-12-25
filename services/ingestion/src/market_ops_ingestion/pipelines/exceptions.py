"""Domain exceptions for the Phase 2A Haystack ingestion pipeline."""


class IngestionError(Exception):
    """Base exception for all Phase 2A ingestion pipeline errors."""


class ExtractionValidationError(IngestionError):
    """Raised when LLM extraction fails JSON parsing or Pydantic validation after retries."""

    def __init__(self, message: str, *, attempts: int, last_error: str) -> None:
        super().__init__(message)
        self.attempts = attempts
        self.last_error = last_error


class EntityResolutionError(IngestionError):
    """Raised when canonical entity resolution fails unexpectedly."""
