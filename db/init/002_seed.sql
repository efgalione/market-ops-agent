-- Phase 1A: Idempotent Seed Data
-- 7 core categories and 40 recurring household items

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
