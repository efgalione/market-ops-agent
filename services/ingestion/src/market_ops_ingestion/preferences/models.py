"""Strict Pydantic v2 contracts for Phase 4 household preference memory."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

PreferenceType = Literal[
    "preferred_merchant",
    "excluded_merchant",
    "brand_preference",
    "cadence_override",
    "budget_rule",
    "dietary_note",
]


class HouseholdPreference(BaseModel):
    """Persisted household preference record."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    pref_key: str = Field(pattern=r"^[a-z0-9_.:-]+$")
    pref_type: PreferenceType
    category_slug: str | None = None
    canonical_item_id: UUID | None = None
    pref_value: dict[str, Any]
    notes: str | None = None
    updated_at: datetime


class PreferenceUpsertRequest(BaseModel):
    """Validated request to create or update a household preference."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    pref_key: str = Field(min_length=1, max_length=120, pattern=r"^[a-z0-9_.:-]+$")
    pref_type: PreferenceType
    category_slug: str | None = None
    canonical_item_id: UUID | None = None
    pref_value: dict[str, Any]
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("category_slug")
    @classmethod
    def _trim_category_slug(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed if trimmed else None


class PreferenceQuery(BaseModel):
    """Bounded query for listing household preferences."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    pref_type: PreferenceType | None = None
    category_slug: str | None = None
    canonical_item_id: UUID | None = None
    limit: int = Field(default=20, ge=1, le=50)


class PreferenceListResult(BaseModel):
    """Bounded list of household preferences."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    preferences: tuple[HouseholdPreference, ...]
    count: int


class PreferenceDeleteResult(BaseModel):
    """Confirmation payload after deleting a household preference."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    deleted: bool
    pref_key: str
