import { z } from "zod";

/**
 * Strict Zod input schemas mirroring the Phase 3A FastAPI REST bridge contracts.
 */

const NonEmptyTrimmedString = z.string().trim().min(1);
const IsoCurrencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "currency must be a 3-letter uppercase ISO 4217 code");
const IsoDateTimeSchema = z.string().datetime({ offset: true });
const UnitSchema = z.enum(["g", "kg", "ml", "l", "unit"]);
const ChannelSchema = z.enum([
  "supermarket",
  "pharmacy",
  "feria",
  "wholesale",
  "online",
  "other",
]);
const SourceTypeSchema = z.enum(["receipt", "promo", "catalog", "manual"]);

export const RetrievalFiltersSchema = z
  .object({
    category_slugs: z.array(NonEmptyTrimmedString).default([]),
    merchants: z.array(NonEmptyTrimmedString).default([]),
    channels: z.array(ChannelSchema).default([]),
    source_types: z.array(SourceTypeSchema).default([]),
    currency: IsoCurrencySchema.optional(),
    as_of: IsoDateTimeSchema.optional(),
    include_expired: z.boolean().default(false),
    observed_after: IsoDateTimeSchema.optional(),
    observed_before: IsoDateTimeSchema.optional(),
  })
  .strict();

export const SearchPriceEvidenceInputSchema = z
  .object({
    query: NonEmptyTrimmedString,
    filters: RetrievalFiltersSchema.optional(),
    top_k: z.number().int().min(1).max(20).default(5),
    dense_weight: z.number().min(0).max(1).default(0.6),
    lexical_weight: z.number().min(0).max(1).default(0.4),
  })
  .strict()
  .refine((val) => val.dense_weight + val.lexical_weight > 0, {
    message: "dense_weight + lexical_weight must be greater than 0",
  });

export const GetPriceHistoryInputSchema = z
  .object({
    canonical_item_id: z.string().uuid().optional(),
    canonical_name: NonEmptyTrimmedString.optional(),
    merchant: NonEmptyTrimmedString.optional(),
    currency: IsoCurrencySchema.optional(),
    lookback_days: z.number().int().min(1).max(3650).default(180),
    limit: z.number().int().min(1).max(200).default(50),
    as_of: IsoDateTimeSchema.optional(),
  })
  .strict()
  .refine(
    (val) => Boolean(val.canonical_item_id || val.canonical_name),
    "either canonical_item_id or canonical_name is required"
  );

export const BasketItemInputSchema = z
  .object({
    canonical_item_id: z.string().uuid().optional(),
    canonical_name: NonEmptyTrimmedString.optional(),
    quantity: z.string().regex(/^\d+(\.\d+)?$/, "quantity must be a positive decimal string"),
    unit: UnitSchema,
  })
  .strict()
  .refine(
    (val) => Boolean(val.canonical_item_id || val.canonical_name),
    "either canonical_item_id or canonical_name is required"
  );

export const ComputeBasketSplitInputSchema = z
  .object({
    items: z.array(BasketItemInputSchema).min(1).max(50),
    currency: IsoCurrencySchema.default("UYU"),
    max_merchants: z.number().int().min(1).max(5).default(3),
    lookback_days: z.number().int().min(1).max(3650).default(90),
    as_of: IsoDateTimeSchema.optional(),
  })
  .strict();

export const FlagPriceSpikeInputSchema = z
  .object({
    canonical_item_id: z.string().uuid().optional(),
    canonical_name: NonEmptyTrimmedString.optional(),
    merchant: NonEmptyTrimmedString.optional(),
    currency: IsoCurrencySchema.default("UYU"),
    lookback_days: z.number().int().min(1).max(3650).default(180),
    spike_threshold_pct: z
      .string()
      .regex(/^\d+(\.\d+)?$/, "spike_threshold_pct must be a decimal string")
      .default("0.20"),
    min_baseline_points: z.number().int().min(2).max(100).default(3),
    as_of: IsoDateTimeSchema.optional(),
  })
  .strict()
  .refine(
    (val) => Boolean(val.canonical_item_id || val.canonical_name),
    "either canonical_item_id or canonical_name is required"
  );

export const ConfirmBasketPlanInputSchema = z
  .object({
    plan_summary: NonEmptyTrimmedString.max(500),
    currency: IsoCurrencySchema,
    estimated_total: z.string().regex(/^\d+(\.\d+)?$/),
    merchant_count: z.number().int().min(1).max(5),
  })
  .strict();

export const PreferenceTypeSchema = z.enum([
  "preferred_merchant",
  "excluded_merchant",
  "brand_preference",
  "cadence_override",
  "budget_rule",
  "dietary_note",
]);

export const GetReplenishmentCadenceInputSchema = z
  .object({
    canonical_item_id: z.string().uuid().optional(),
    canonical_name: NonEmptyTrimmedString.optional(),
    merchant: NonEmptyTrimmedString.optional(),
    lookback_days: z.number().int().min(7).max(3650).default(365),
    min_observations: z.number().int().min(2).max(20).default(2),
    due_soon_window_days: z.number().int().min(0).max(30).default(3),
    cadence_override_days: z.number().int().min(1).max(365).optional(),
    as_of: IsoDateTimeSchema.optional(),
  })
  .strict()
  .refine(
    (val) => Boolean(val.canonical_item_id || val.canonical_name),
    "either canonical_item_id or canonical_name is required"
  );

export const GetHouseholdPreferencesInputSchema = z
  .object({
    pref_type: PreferenceTypeSchema.optional(),
    category_slug: NonEmptyTrimmedString.optional(),
    canonical_item_id: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict();

export const UpdateHouseholdPreferenceInputSchema = z
  .object({
    action: z.enum(["upsert", "delete"]),
    pref_key: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9_.:-]+$/),
    pref_type: PreferenceTypeSchema.optional(),
    category_slug: NonEmptyTrimmedString.optional(),
    canonical_item_id: z.string().uuid().optional(),
    pref_value: z.record(z.string(), z.unknown()).optional(),
    notes: NonEmptyTrimmedString.max(500).optional(),
  })
  .strict()
  .refine(
    (val) =>
      val.action === "delete" ||
      (val.pref_type !== undefined && val.pref_value !== undefined),
    "pref_type and pref_value are required when action is 'upsert'"
  );

export type SearchPriceEvidenceInput = z.infer<typeof SearchPriceEvidenceInputSchema>;
export type GetPriceHistoryInput = z.infer<typeof GetPriceHistoryInputSchema>;
export type ComputeBasketSplitInput = z.infer<typeof ComputeBasketSplitInputSchema>;
export type FlagPriceSpikeInput = z.infer<typeof FlagPriceSpikeInputSchema>;
export type ConfirmBasketPlanInput = z.infer<typeof ConfirmBasketPlanInputSchema>;
export type GetReplenishmentCadenceInput = z.infer<
  typeof GetReplenishmentCadenceInputSchema
>;
export type GetHouseholdPreferencesInput = z.infer<
  typeof GetHouseholdPreferencesInputSchema
>;
export type UpdateHouseholdPreferenceInput = z.infer<
  typeof UpdateHouseholdPreferenceInputSchema
>;
