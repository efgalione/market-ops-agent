"""Domain exceptions for deterministic analytics."""


class AnalyticsError(Exception):
    """Base exception for deterministic analytics failures."""


class ItemNotFoundError(AnalyticsError):
    """Raised when a requested canonical item does not exist in the catalog."""


class RepositoryUnavailableError(AnalyticsError):
    """Raised when the analytics repository is unavailable or misconfigured."""
