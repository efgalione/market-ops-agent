-- Phase 1A: Idempotent Seed Data
-- 7 core categories, 40 recurring household items, and initial multi-merchant observations

INSERT INTO categories (slug, display_name)
VALUES
    ('drogueria', 'Drogueria & Cleaning'),
    ('alimento', 'Pantry & Dry Food'),
    ('feria', 'Produce & Farmers Market'),
    ('higiene', 'Household Hygiene'),
    ('cuidado_personal', 'Personal Care'),
    ('carnes', 'Meat & Poultry'),
    ('congelados', 'Frozen Foods')
ON CONFLICT (slug) DO NOTHING;

WITH category_map AS (
    SELECT id, slug FROM categories
),
seed_items(category_slug, canonical_name, default_unit, expected_cadence_days) AS (
    VALUES
        -- drogueria (6 items)
        ('drogueria', 'Liquid Laundry Detergent', 'l', 30),
        ('drogueria', 'Dishwashing Liquid', 'ml', 30),
        ('drogueria', 'Chlorine Bleach', 'l', 30),
        ('drogueria', 'All-Purpose Floor Cleaner', 'l', 30),
        ('drogueria', 'Disinfectant Spray', 'ml', 45),
        ('drogueria', 'Dishwasher Tablets', 'pack', 45),
        -- alimento (9 items)
        ('alimento', 'Long-Grain White Rice', 'kg', 14),
        ('alimento', 'Spaghetti Pasta', 'g', 14),
        ('alimento', 'Extra Virgin Olive Oil', 'ml', 30),
        ('alimento', 'Whole Milk UHT', 'l', 7),
        ('alimento', 'Rolled Oats', 'kg', 14),
        ('alimento', 'Ground Coffee', 'g', 21),
        ('alimento', 'Black Beans', 'kg', 21),
        ('alimento', 'Greek Yogurt', 'g', 7),
        ('alimento', 'Large Chicken Eggs', 'pack', 7),
        -- feria (7 items)
        ('feria', 'Hass Avocado', 'kg', 7),
        ('feria', 'Roma Tomatoes', 'kg', 7),
        ('feria', 'Yellow Onions', 'kg', 14),
        ('feria', 'Russet Potatoes', 'kg', 14),
        ('feria', 'Cavendish Bananas', 'kg', 7),
        ('feria', 'Fuji Apples', 'kg', 7),
        ('feria', 'Fresh Lemons', 'kg', 14),
        -- higiene (5 items)
        ('higiene', 'Toilet Paper 12-Roll', 'pack', 21),
        ('higiene', 'Kitchen Paper Towels', 'pack', 21),
        ('higiene', 'Heavy-Duty Trash Bags', 'pack', 30),
        ('higiene', 'Facial Tissues Box', 'pack', 30),
        ('higiene', 'Kitchen Sponges', 'pack', 30),
        -- cuidado_personal (5 items)
        ('cuidado_personal', 'Fluoride Toothpaste', 'ml', 45),
        ('cuidado_personal', 'Moisturizing Shampoo', 'ml', 45),
        ('cuidado_personal', 'Liquid Hand Soap', 'ml', 30),
        ('cuidado_personal', 'Roll-On Deodorant', 'ml', 45),
        ('cuidado_personal', 'Daily Sunscreen SPF 50', 'ml', 60),
        -- carnes (4 items)
        ('carnes', 'Boneless Chicken Breast', 'kg', 7),
        ('carnes', 'Lean Ground Beef', 'kg', 14),
        ('carnes', 'Pork Tenderloin', 'kg', 14),
        ('carnes', 'Atlantic Salmon Fillet', 'kg', 14),
        -- congelados (4 items)
        ('congelados', 'Frozen Green Peas', 'g', 14),
        ('congelados', 'Frozen Mixed Berries', 'g', 14),
        ('congelados', 'Frozen Broccoli Florets', 'g', 14),
        ('congelados', 'Frozen French Fries', 'kg', 21)
)
INSERT INTO canonical_items (category_id, canonical_name, default_unit, expected_cadence_days)
SELECT cm.id, si.canonical_name, si.default_unit, si.expected_cadence_days
FROM seed_items si
JOIN category_map cm ON cm.slug = si.category_slug
ON CONFLICT (canonical_name) DO NOTHING;

WITH seed_obs(item_name, merchant, channel, observed_at, currency, total_price, quantity, unit, notes) AS (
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
INSERT INTO price_observations (
    canonical_item_id,
    merchant,
    channel,
    observed_at,
    currency,
    total_price,
    quantity,
    unit,
    source_type,
    notes
)
SELECT
    ci.id,
    so.merchant,
    so.channel,
    so.observed_at,
    so.currency,
    so.total_price,
    so.quantity,
    so.unit,
    'seed',
    so.notes
FROM seed_obs so
JOIN canonical_items ci ON ci.canonical_name = so.item_name
WHERE NOT EXISTS (
    SELECT 1
    FROM price_observations po
    WHERE po.canonical_item_id = ci.id
      AND po.merchant = so.merchant
      AND po.observed_at = so.observed_at
      AND po.source_type = 'seed'
);
