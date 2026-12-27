# preference-memory Specification

## Purpose

Provides persistent, schema-validated household preference memory (preferred/excluded merchants, brand preferences, cadence overrides, budget rules, and dietary notes) stored in PostgreSQL and exposed via deterministic repository CRUD.

## ADDED Requirements

### Requirement: Persistent Household Preferences Schema
The PostgreSQL schema SHALL include a `household_preferences` table with `id` (UUID PK), `pref_key` (unique slug matching `^[a-z0-9_.:-]+$`), `pref_type` constrained to `('preferred_merchant', 'excluded_merchant', 'brand_preference', 'cadence_override', 'budget_rule', 'dietary_note')`, optional `category_id` and `canonical_item_id` foreign keys with `ON DELETE RESTRICT`, `pref_value` constrained to JSON objects (`jsonb_typeof(pref_value) = 'object'`), optional `notes`, and `updated_at`.

#### Scenario: Rejecting invalid preference type or non-object JSON value
- **WHEN** an insert or update attempts to store an unsupported `pref_type` or a non-object `pref_value`
- **THEN** PostgreSQL rejects the write via `CHECK` constraint

### Requirement: Strict Preference Contracts and Bounded CRUD
The Python service SHALL define immutable Pydantic v2 models (`extra="forbid"`, `frozen=True`) for preference queries, upserts, and results (`HouseholdPreference`, `PreferenceUpsertRequest`, `PreferenceQuery`, `PreferenceListResult`), and provide deterministic repository methods `list_preferences`, `upsert_preference`, and `delete_preference`.

#### Scenario: Upserting an existing preference key updates in place
- **WHEN** `upsert_preference` is called with an existing `pref_key`
- **THEN** the stored `pref_type`, `pref_value`, `notes`, and `updated_at` are updated idempotently without creating duplicate rows

#### Scenario: Listing preferences enforces a bounded limit
- **WHEN** `list_preferences` is called with `limit` (1..50, default 20) and optional filters (`pref_type`, `category_slug`, `canonical_item_id`)
- **THEN** at most `limit` matching preferences are returned ordered by `updated_at DESC, pref_key ASC`
