export type SourceType = "receipt" | "catalog" | "promo" | "manual";

export interface IngestRequest {
  raw_text: string;
  source_type?: SourceType;
  merchant?: string;
  valid_from?: string;
  valid_to?: string;
}

export interface IngestObservation {
  observation_id: string;
  canonical_item_id: string;
  canonical_name: string;
  category_slug: string;
  merchant: string;
  channel: string;
  observed_at: string;
  currency: string;
  total_price: string;
  quantity: string;
  unit: string;
  source_type: SourceType;
  content_hash?: string | null;
  normalized_price: {
    unit_price: string;
    canonical_unit: string;
    canonical_quantity: string;
    currency: string;
  };
}

export interface IngestResult {
  inserted_count: number;
  skipped_duplicate_count: number;
  unresolved_count: number;
  merchant: string;
  source_type: SourceType;
  observations: IngestObservation[];
  unresolved_items: Array<{ raw_item_name: string; status: string }>;
}

export interface EvidenceSearchRequest {
  query: string;
  top_k: number;
  filters?: {
    category_slugs?: string[];
    merchants?: string[];
    as_of?: string;
  };
}

export interface EvidenceItem {
  document_id: string;
  content: string;
  canonical_name: string;
  category_slug: string;
  merchant: string;
  currency: string;
  unit_price: string;
  canonical_unit: string;
  observed_at: string;
  rrf_score: number;
}

export interface EvidenceSearchResult {
  query: string;
  total_candidates: number;
  items: EvidenceItem[];
}

export interface PriceHistoryPoint {
  observed_at: string;
  merchant: string;
  unit_price: string;
  canonical_unit: string;
  currency: string;
  source_type: string;
}

export interface PriceHistoryResult {
  canonical_name: string;
  canonical_unit: string;
  currency: string;
  observation_count: number;
  min_unit_price: string | null;
  max_unit_price: string | null;
  avg_unit_price: string | null;
  latest_unit_price: string | null;
  points: PriceHistoryPoint[];
}

export interface PriceSpikeResult {
  canonical_name: string;
  status: "spike" | "ok" | "insufficient_data";
  is_spike: boolean;
  latest_unit_price: string | null;
  rolling_baseline_price: string | null;
  delta_pct: string | null;
  currency: string | null;
}

export interface CadenceResult {
  canonical_name: string;
  cadence_label: string;
  median_interval_days: string | null;
  days_since_last_purchase: number | null;
  next_expected_date: string | null;
  replenishment_status: string;
}

export interface BasketSplitItemInput {
  canonical_name: string;
  quantity: string;
  unit: "kg" | "g" | "l" | "ml" | "unit" | "pack";
}

export interface BasketSplitItemAllocation {
  canonical_item_id: string;
  canonical_name: string;
  merchant: string;
  requested_quantity: string;
  requested_unit: string;
  unit_price: string;
  estimated_cost: string;
  observed_at: string;
}

export interface UncoveredBasketItem {
  canonical_item_id: string | null;
  canonical_name: string | null;
  requested_quantity: string;
  requested_unit: string;
  reason: string;
}

export interface SingleMerchantBaseline {
  merchant: string;
  total_cost: string;
}

export interface BasketSplitResult {
  currency: string;
  allocations: BasketSplitItemAllocation[];
  uncovered_items: UncoveredBasketItem[];
  merchants_used: string[];
  total_cost: string;
  single_merchant_baseline: SingleMerchantBaseline | null;
  estimated_savings: string;
}

export interface AuditEvent {
  timestamp: string;
  event_type: string;
  tool_name: string;
  status: string;
  duration_ms: number;
}

export type AgentAskResponse =
  | {
      status: "completed";
      answer: string;
      traceId: string;
      auditEvents: AuditEvent[];
    }
  | {
      status: "awaiting_hitl";
      requestId: string;
      action: string;
      summary: string;
      payload: Record<string, unknown>;
      traceId: string;
    };

export class ApiClientError extends Error {
  readonly status: number;
  readonly traceId: string | null;

  constructor(message: string, status: number, traceId: string | null) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.traceId = traceId;
  }
}
