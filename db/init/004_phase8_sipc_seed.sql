-- Phase 8: SIPC-backed source provenance, price events, and canonical catalog scope.

ALTER TABLE price_observations
    ADD COLUMN IF NOT EXISTS source_provider TEXT,
    ADD COLUMN IF NOT EXISTS source_record_id TEXT,
    ADD COLUMN IF NOT EXISTS source_article_id TEXT,
    ADD COLUMN IF NOT EXISTS source_store_id TEXT,
    ADD COLUMN IF NOT EXISTS source_url TEXT,
    ADD COLUMN IF NOT EXISTS source_date DATE,
    ADD COLUMN IF NOT EXISTS freshness TEXT,
    ADD COLUMN IF NOT EXISTS source_verdict TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_price_observations_source_identity
    ON price_observations (source_provider, source_record_id)
    WHERE source_provider IS NOT NULL AND source_record_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS sipc_price_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_record_id TEXT NOT NULL UNIQUE,
    source_provider TEXT NOT NULL,
    source_article_id TEXT NOT NULL,
    source_store_id TEXT NOT NULL,
    canonical_item_id UUID NOT NULL REFERENCES canonical_items(id) ON DELETE RESTRICT,
    merchant TEXT NOT NULL,
    source_day DATE NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    from_price NUMERIC(12, 2),
    to_price NUMERIC(12, 2) NOT NULL,
    change_pct NUMERIC(18, 9),
    source_url TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_sipc_events_merchant_nonempty CHECK (length(trim(merchant)) > 0),
    CONSTRAINT chk_sipc_events_from_nonnegative CHECK (from_price IS NULL OR from_price >= 0),
    CONSTRAINT chk_sipc_events_to_positive CHECK (to_price > 0)
);

CREATE INDEX IF NOT EXISTS idx_sipc_price_events_item_time
    ON sipc_price_events (canonical_item_id, observed_at DESC);

CREATE INDEX IF NOT EXISTS idx_sipc_price_events_store_time
    ON sipc_price_events (source_store_id, observed_at DESC);

WITH category_map AS (
    SELECT id, slug FROM categories
),
phase8_items(canonical_name, category_slug, default_unit) AS (
    VALUES
        ('Sunflower Oil', 'alimento', 'l'),
        ('Carbonated Water', 'alimento', 'l'),
        ('White Rice', 'alimento', 'kg'),
        ('White Sugar', 'alimento', 'kg'),
        ('Packaged Coffee', 'alimento', 'g'),
        ('Beer', 'alimento', 'l'),
        ('Water Crackers', 'alimento', 'g'),
        ('Wheat Flour 0000', 'alimento', 'kg'),
        ('Coca-Cola', 'alimento', 'l'),
        ('Salt', 'alimento', 'g'),
        ('Yerba Mate', 'alimento', 'kg'),
        ('Cotton', 'higiene', 'g'),
        ('Dishwashing Detergent', 'drogueria', 'l'),
        ('Chlorine Bleach', 'drogueria', 'l'),
        ('Laundry Powder', 'drogueria', 'g'),
        ('Toilet Paper', 'higiene', 'unit'),
        ('Shampoo', 'cuidado_personal', 'ml'),
        ('Bananas', 'feria', 'kg'),
        ('Eggs', 'alimento', 'unit'),
        ('Lettuce', 'feria', 'unit'),
        ('Leonesa Cold Cut', 'carnes', 'kg'),
        ('Butter', 'alimento', 'g'),
        ('Apples', 'feria', 'kg'),
        ('Sliced Bread', 'alimento', 'g'),
        ('Frankfurters', 'carnes', 'unit'),
        ('Potatoes', 'feria', 'kg'),
        ('Grated Cheese', 'alimento', 'g'),
        ('Fresh Tomatoes', 'feria', 'kg'),
        ('Yogurt', 'alimento', 'l'),
        ('Beef Burgers', 'carnes', 'unit')
)
INSERT INTO canonical_items (category_id, canonical_name, default_unit)
SELECT cm.id, pi.canonical_name, pi.default_unit
FROM phase8_items pi
JOIN category_map cm ON cm.slug = pi.category_slug
ON CONFLICT (canonical_name) DO NOTHING;

WITH synthetic_seed_rows(
    item_name, merchant, channel, observed_at, currency, total_price, quantity, unit, notes
) AS (
    VALUES
        ('Liquid Laundry Detergent', 'Tienda Inglesa', 'in_store', '2026-12-01T10:00:00Z'::timestamptz, 'UYU', 649.00, 3.0000, 'l', '3L bottle regular price'),
        ('Liquid Laundry Detergent', 'Disco', 'online', '2026-12-05T14:30:00Z'::timestamptz, 'UYU', 579.00, 3.0000, 'l', 'Online promo pack'),
        ('Whole Milk UHT', 'Tata', 'in_store', '2026-12-10T11:00:00Z'::timestamptz, 'UYU', 52.00, 1.0000, 'l', '1L carton'),
        ('Whole Milk UHT', 'Devoto', 'in_store', '2026-12-12T16:15:00Z'::timestamptz, 'UYU', 55.00, 1.0000, 'l', '1L carton'),
        ('Hass Avocado', 'Feria Vecinal', 'fair', '2026-12-14T09:30:00Z'::timestamptz, 'UYU', 240.00, 1.0000, 'kg', 'Weekend fair price'),
        ('Hass Avocado', 'Tienda Inglesa', 'in_store', '2026-12-15T18:00:00Z'::timestamptz, 'UYU', 320.00, 1.0000, 'kg', 'Supermarket loose kg'),
        ('Boneless Chicken Breast', 'Disco', 'in_store', '2026-12-16T12:00:00Z'::timestamptz, 'UYU', 349.00, 1.0000, 'kg', 'Tray 1kg'),
        ('Boneless Chicken Breast', 'Macro Mercado', 'wholesale', '2026-12-17T10:45:00Z'::timestamptz, 'UYU', 620.00, 2.0000, 'kg', '2kg wholesale bag'),
        ('Toilet Paper 12-Roll', 'Tata', 'online', '2026-12-08T15:00:00Z'::timestamptz, 'UYU', 310.00, 1.0000, 'pack', '12-roll double sheet'),
        ('Fluoride Toothpaste', 'Farmashop', 'in_store', '2026-12-09T17:20:00Z'::timestamptz, 'UYU', 185.00, 90.0000, 'ml', '90ml tube'),
        ('Fluoride Toothpaste', 'San Roque', 'app', '2026-12-11T13:10:00Z'::timestamptz, 'UYU', 169.00, 90.0000, 'ml', 'App discount'),
        ('Frozen Mixed Berries', 'Tienda Inglesa', 'online', '2026-12-18T19:00:00Z'::timestamptz, 'UYU', 295.00, 500.0000, 'g', '500g bag')
)
DELETE FROM price_observations po
USING canonical_items ci, synthetic_seed_rows fake
WHERE po.canonical_item_id = ci.id
  AND ci.canonical_name = fake.item_name
  AND po.merchant = fake.merchant
  AND po.channel = fake.channel
  AND po.observed_at = fake.observed_at
  AND po.currency = fake.currency
  AND po.total_price = fake.total_price
  AND po.quantity = fake.quantity
  AND po.unit = fake.unit
  AND po.source_type = 'seed'
  AND po.notes = fake.notes
  AND po.valid_from IS NULL
  AND po.valid_to IS NULL
  AND po.content_hash IS NULL
  AND po.source_provider IS NULL;
