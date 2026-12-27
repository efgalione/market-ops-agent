"""Phase 4 household preference memory package."""

from market_ops_ingestion.preferences.models import (
    HouseholdPreference,
    PreferenceDeleteResult,
    PreferenceListResult,
    PreferenceQuery,
    PreferenceType,
    PreferenceUpsertRequest,
)
from market_ops_ingestion.preferences.repository import (
    InMemoryPreferenceRepository,
    PreferenceRepositoryProtocol,
    PsycopgPreferenceRepository,
)

__all__ = [
    "HouseholdPreference",
    "InMemoryPreferenceRepository",
    "PreferenceDeleteResult",
    "PreferenceListResult",
    "PreferenceQuery",
    "PreferenceRepositoryProtocol",
    "PreferenceType",
    "PreferenceUpsertRequest",
    "PsycopgPreferenceRepository",
]
