-- Phase 4: Idempotent Re-ingestion & Household Preference Memory
-- Adds content_hash deduplication on price_observations and household_preferences table.

ALTER TABLE price_observations
    ADD COLUMN IF NOT EXISTS content_hash CHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS idx_price_observations_content_hash
    ON price_observations (content_hash)
    WHERE content_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS household_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pref_key TEXT NOT NULL UNIQUE,
    pref_type TEXT NOT NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
    canonical_item_id UUID REFERENCES canonical_items(id) ON DELETE RESTRICT,
    pref_value JSONB NOT NULL,
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_household_prefs_key_format CHECK (pref_key ~ '^[a-z0-9_.:-]+$'),
    CONSTRAINT chk_household_prefs_type CHECK (
        pref_type IN (
            'preferred_merchant',
            'excluded_merchant',
            'brand_preference',
            'cadence_override',
            'budget_rule',
            'dietary_note'
        )
    ),
    CONSTRAINT chk_household_prefs_value_object CHECK (jsonb_typeof(pref_value) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_household_preferences_type
    ON household_preferences (pref_type, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_household_preferences_item
    ON household_preferences (canonical_item_id)
    WHERE canonical_item_id IS NOT NULL;
