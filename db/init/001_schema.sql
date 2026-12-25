-- Phase 1A: Relational Schema & pgvector Extension Readiness
-- Strict CHECK constraints and ON DELETE RESTRICT guardrails

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_categories_slug_format CHECK (slug ~ '^[a-z0-9_]+$'),
    CONSTRAINT chk_categories_display_name_nonempty CHECK (length(trim(display_name)) > 0)
);

CREATE TABLE IF NOT EXISTS canonical_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    canonical_name TEXT NOT NULL UNIQUE,
    default_unit TEXT NOT NULL,
    expected_cadence_days INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_canonical_items_name_nonempty CHECK (length(trim(canonical_name)) > 0),
    CONSTRAINT chk_canonical_items_default_unit CHECK (default_unit IN ('kg', 'g', 'l', 'ml', 'unit', 'pack')),
    CONSTRAINT chk_canonical_items_cadence_positive CHECK (expected_cadence_days IS NULL OR expected_cadence_days > 0)
);

CREATE TABLE IF NOT EXISTS price_observations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    canonical_item_id UUID NOT NULL REFERENCES canonical_items(id) ON DELETE RESTRICT,
    merchant TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'in_store',
    observed_at TIMESTAMPTZ NOT NULL,
    currency CHAR(3) NOT NULL,
    total_price NUMERIC(12, 2) NOT NULL,
    quantity NUMERIC(12, 4) NOT NULL,
    unit TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'seed',
    valid_from TIMESTAMPTZ,
    valid_to TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_price_obs_merchant_nonempty CHECK (length(trim(merchant)) > 0),
    CONSTRAINT chk_price_obs_channel CHECK (channel IN ('in_store', 'online', 'app', 'wholesale', 'fair')),
    CONSTRAINT chk_price_obs_currency_iso4217 CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT chk_price_obs_total_price_positive CHECK (total_price > 0),
    CONSTRAINT chk_price_obs_quantity_positive CHECK (quantity > 0),
    CONSTRAINT chk_price_obs_unit CHECK (unit IN ('kg', 'g', 'l', 'ml', 'unit', 'pack')),
    CONSTRAINT chk_price_obs_source_type CHECK (source_type IN ('seed', 'receipt', 'catalog', 'promo', 'manual')),
    CONSTRAINT chk_price_obs_valid_window CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);

CREATE INDEX IF NOT EXISTS idx_price_observations_item_time
    ON price_observations (canonical_item_id, observed_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_observations_merchant_time
    ON price_observations (merchant, observed_at DESC);

CREATE INDEX IF NOT EXISTS idx_canonical_items_category
    ON canonical_items (category_id);
