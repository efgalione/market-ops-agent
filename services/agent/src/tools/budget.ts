import { sanitizeAndWrapUntrustedText } from "../prompts/system.js";

/**
 * Deterministic context and row-budget compactors so raw DB rows
 * or oversized untrusted snippets never flood the LLM context window.
 */

export interface ContextBudgetLimits {
  readonly maxEvidenceItems: number;
  readonly maxHistoryPoints: number;
  readonly maxSnippetChars: number;
}

export interface RawEvidenceItem {
  readonly document_id: string;
  readonly canonical_item_id: string;
  readonly canonical_name: string;
  readonly category_slug: string;
  readonly merchant: string;
  readonly channel: string;
  readonly source_type: string;
  readonly observed_at: string;
  readonly valid_from?: string | null;
  readonly valid_to?: string | null;
  readonly currency: string;
  readonly normalized_unit_price: string | number;
  readonly normalized_unit: string;
  readonly content: string;
  readonly score: number;
}

export interface RawHybridRetrievalResult {
  readonly query: string;
  readonly as_of: string;
  readonly total_candidates: number;
  readonly items: readonly RawEvidenceItem[];
}

export interface RawPriceHistoryPoint {
  readonly observation_id: string;
  readonly merchant: string;
  readonly channel: string;
  readonly observed_at: string;
  readonly currency: string;
  readonly unit_price: string | number;
  readonly canonical_unit: string;
  readonly total_price: string | number;
  readonly quantity: string | number;
  readonly unit: string;
  readonly source_type: string;
}

export interface RawPriceHistoryResult {
  readonly canonical_item_id: string;
  readonly canonical_name: string;
  readonly canonical_unit: string;
  readonly currency: string | null;
  readonly observation_count: number;
  readonly min_unit_price: string | number | null;
  readonly max_unit_price: string | number | null;
  readonly median_unit_price: string | number | null;
  readonly latest_unit_price: string | number | null;
  readonly points: readonly RawPriceHistoryPoint[];
}

export function compactEvidenceResult(
  raw: RawHybridRetrievalResult,
  limits: ContextBudgetLimits
) {
  const sliced = raw.items.slice(0, limits.maxEvidenceItems);
  let anySnippetTruncated = false;

  const compactedItems = sliced.map((item) => {
    const snippet = sanitizeAndWrapUntrustedText(
      item.content,
      limits.maxSnippetChars
    );
    const merchant = sanitizeAndWrapUntrustedText(item.merchant, 80);
    if (snippet.wasTruncated || merchant.wasTruncated) {
      anySnippetTruncated = true;
    }

    return {
      canonical_item_id: item.canonical_item_id,
      canonical_name: item.canonical_name,
      category_slug: item.category_slug,
      merchant: merchant.wrapped,
      channel: item.channel,
      source_type: item.source_type,
      observed_at: item.observed_at,
      valid_from: item.valid_from ?? null,
      valid_to: item.valid_to ?? null,
      currency: item.currency,
      normalized_unit_price: String(item.normalized_unit_price),
      normalized_unit: item.normalized_unit,
      score: item.score,
      evidence_snippet: snippet.wrapped,
    };
  });

  const rowsTruncated = raw.items.length > limits.maxEvidenceItems;

  return {
    ok: true as const,
    query: raw.query,
    as_of: raw.as_of,
    total_candidates: raw.total_candidates,
    returned_count: compactedItems.length,
    truncated: rowsTruncated || anySnippetTruncated,
    items: compactedItems,
  };
}

export function compactPriceHistoryResult(
  raw: RawPriceHistoryResult,
  limits: ContextBudgetLimits
) {
  const sliced = raw.points.slice(0, limits.maxHistoryPoints);
  const truncated = raw.points.length > limits.maxHistoryPoints;

  const compactedPoints = sliced.map((point) => ({
    merchant: sanitizeAndWrapUntrustedText(point.merchant, 80).wrapped,
    channel: point.channel,
    observed_at: point.observed_at,
    currency: point.currency,
    unit_price: String(point.unit_price),
    canonical_unit: point.canonical_unit,
    source_type: point.source_type,
  }));

  return {
    ok: true as const,
    canonical_item_id: raw.canonical_item_id,
    canonical_name: raw.canonical_name,
    canonical_unit: raw.canonical_unit,
    currency: raw.currency,
    observation_count: raw.observation_count,
    min_unit_price:
      raw.min_unit_price !== null ? String(raw.min_unit_price) : null,
    max_unit_price:
      raw.max_unit_price !== null ? String(raw.max_unit_price) : null,
    median_unit_price:
      raw.median_unit_price !== null ? String(raw.median_unit_price) : null,
    latest_unit_price:
      raw.latest_unit_price !== null ? String(raw.latest_unit_price) : null,
    returned_points: compactedPoints.length,
    truncated,
    points: compactedPoints,
  };
}

export interface RawHouseholdPreference {
  readonly id: string;
  readonly pref_key: string;
  readonly pref_type: string;
  readonly category_slug?: string | null;
  readonly canonical_item_id?: string | null;
  readonly pref_value: Record<string, unknown>;
  readonly notes?: string | null;
  readonly updated_at: string;
}

export interface RawPreferenceListResult {
  readonly preferences: readonly RawHouseholdPreference[];
  readonly count: number;
}

export function compactPreferencesResult(
  raw: RawPreferenceListResult,
  limits: ContextBudgetLimits
) {
  const sliced = raw.preferences.slice(0, limits.maxEvidenceItems);
  const truncated = raw.preferences.length > limits.maxEvidenceItems;

  const preferences = sliced.map((pref) => ({
    pref_key: pref.pref_key,
    pref_type: pref.pref_type,
    category_slug: pref.category_slug ?? null,
    canonical_item_id: pref.canonical_item_id ?? null,
    pref_value: pref.pref_value,
    notes: pref.notes
      ? sanitizeAndWrapUntrustedText(pref.notes, limits.maxSnippetChars).wrapped
      : null,
    updated_at: pref.updated_at,
  }));

  return {
    ok: true as const,
    total_count: raw.count,
    returned_count: preferences.length,
    truncated,
    preferences,
  };
}
