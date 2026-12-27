import { tool } from "@strands-agents/sdk";
import type { JSONValue } from "@strands-agents/sdk";
import type { BridgeClient } from "../client/bridgeClient.js";
import type { AuditLogger } from "../hooks/auditHook.js";
import type { HitlPrompter } from "../hooks/hitlGate.js";
import {
  compactEvidenceResult,
  compactPreferencesResult,
  compactPriceHistoryResult,
  type ContextBudgetLimits,
  type RawHybridRetrievalResult,
  type RawPreferenceListResult,
  type RawPriceHistoryResult,
} from "./budget.js";
import {
  ConfirmBasketPlanInputSchema,
  ComputeBasketSplitInputSchema,
  FlagPriceSpikeInputSchema,
  GetHouseholdPreferencesInputSchema,
  GetPriceHistoryInputSchema,
  GetReplenishmentCadenceInputSchema,
  SearchPriceEvidenceInputSchema,
  UpdateHouseholdPreferenceInputSchema,
} from "./schemas.js";

export interface ToolFactoryDeps {
  readonly bridgeClient: BridgeClient;
  readonly auditLogger: AuditLogger;
  readonly hitlPrompter: HitlPrompter;
  readonly budgetLimits: ContextBudgetLimits;
}

async function runAuditedBridgeCall(
  toolName: string,
  auditLogger: AuditLogger,
  fn: () => Promise<{
    result: JSONValue;
    ok: boolean;
    truncated?: boolean;
    errorCode?: string;
  }>
): Promise<JSONValue> {
  const startedAt = performance.now();
  try {
    const outcome = await fn();
    const durationMs = Math.round(performance.now() - startedAt);
    auditLogger.record({
      timestamp: new Date().toISOString(),
      event_type: "tool_call",
      tool_name: toolName,
      status: outcome.ok ? "ok" : "error",
      duration_ms: durationMs,
      ...(outcome.truncated !== undefined ? { truncated: outcome.truncated } : {}),
      ...(outcome.errorCode ? { error_code: outcome.errorCode } : {}),
    });
    return outcome.result;
  } catch (err) {
    const durationMs = Math.round(performance.now() - startedAt);
    const message = err instanceof Error ? err.message : "Unknown tool error";
    auditLogger.record({
      timestamp: new Date().toISOString(),
      event_type: "tool_call",
      tool_name: toolName,
      status: "error",
      duration_ms: durationMs,
      error_code: "UNEXPECTED_ERROR",
    });
    return {
      ok: false,
      error_code: "UNEXPECTED_ERROR",
      message,
    };
  }
}

export function createMarketOpsTools(deps: ToolFactoryDeps) {
  const searchPriceEvidence = tool({
    name: "search_price_evidence",
    description:
      "Search historical receipt and promo price evidence using hybrid dense + lexical RAG. Put category_slugs, merchants, channels, currency, or as_of inside the nested `filters` object.",
    inputSchema: SearchPriceEvidenceInputSchema,
    callback: async (rawInput) => {
      const parsed = SearchPriceEvidenceInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      return runAuditedBridgeCall("search_price_evidence", deps.auditLogger, async () => {
        const res = await deps.bridgeClient.post<RawHybridRetrievalResult>(
          "/v1/evidence/search",
          parsed.data
        );
        if (!res.ok) {
          return {
            ok: false,
            errorCode: res.error_code,
            result: {
              ok: false,
              error_code: res.error_code,
              message: res.message,
            },
          };
        }
        const compacted = compactEvidenceResult(res.data, deps.budgetLimits);
        return {
          ok: true,
          truncated: compacted.truncated,
          result: compacted as unknown as JSONValue,
        };
      });
    },
  });

  const getPriceHistory = tool({
    name: "get_price_history",
    description:
      "Fetch deterministic normalized unit-price history and summary statistics (min, max, median, latest) for a canonical item.",
    inputSchema: GetPriceHistoryInputSchema,
    callback: async (rawInput) => {
      const parsed = GetPriceHistoryInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      return runAuditedBridgeCall("get_price_history", deps.auditLogger, async () => {
        const res = await deps.bridgeClient.post<RawPriceHistoryResult>(
          "/v1/analytics/price-history",
          parsed.data
        );
        if (!res.ok) {
          return {
            ok: false,
            errorCode: res.error_code,
            result: {
              ok: false,
              error_code: res.error_code,
              message: res.message,
            },
          };
        }
        const compacted = compactPriceHistoryResult(res.data, deps.budgetLimits);
        return {
          ok: true,
          truncated: compacted.truncated,
          result: compacted as unknown as JSONValue,
        };
      });
    },
  });

  const computeBasketSplit = tool({
    name: "compute_basket_split",
    description:
      "Compute an optimized deterministic multi-merchant shopping basket split using exact Decimal unit-price math.",
    inputSchema: ComputeBasketSplitInputSchema,
    callback: async (rawInput) => {
      const parsed = ComputeBasketSplitInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      return runAuditedBridgeCall("compute_basket_split", deps.auditLogger, async () => {
        const res = await deps.bridgeClient.post<JSONValue>(
          "/v1/analytics/basket-split",
          parsed.data
        );
        if (!res.ok) {
          return {
            ok: false,
            errorCode: res.error_code,
            result: {
              ok: false,
              error_code: res.error_code,
              message: res.message,
            },
          };
        }
        return {
          ok: true,
          result: { ok: true, data: res.data },
        };
      });
    },
  });

  const flagPriceSpike = tool({
    name: "flag_price_spike",
    description:
      "Detect deterministic unit-price anomalies by comparing the latest price against the rolling median baseline.",
    inputSchema: FlagPriceSpikeInputSchema,
    callback: async (rawInput) => {
      const parsed = FlagPriceSpikeInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      return runAuditedBridgeCall("flag_price_spike", deps.auditLogger, async () => {
        const res = await deps.bridgeClient.post<JSONValue>(
          "/v1/analytics/price-spike",
          parsed.data
        );
        if (!res.ok) {
          return {
            ok: false,
            errorCode: res.error_code,
            result: {
              ok: false,
              error_code: res.error_code,
              message: res.message,
            },
          };
        }
        return {
          ok: true,
          result: { ok: true, data: res.data },
        };
      });
    },
  });

  const confirmBasketPlan = tool({
    name: "confirm_basket_plan",
    description:
      "Request explicit Human-in-the-Loop (HITL) approval from the user before confirming or committing a recommended shopping basket plan.",
    inputSchema: ConfirmBasketPlanInputSchema,
    callback: async (rawInput) => {
      const parsed = ConfirmBasketPlanInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      const startedAt = performance.now();
      const approved = await deps.hitlPrompter({
        actionName: "confirm_basket_plan",
        summary: parsed.data.plan_summary,
        details: {
          currency: parsed.data.currency,
          estimated_total: parsed.data.estimated_total,
          merchant_count: parsed.data.merchant_count,
        },
      });
      const durationMs = Math.round(performance.now() - startedAt);

      deps.auditLogger.record({
        timestamp: new Date().toISOString(),
        event_type: "hitl_decision",
        tool_name: "confirm_basket_plan",
        status: approved ? "approved" : "rejected",
        duration_ms: durationMs,
        metadata: {
          currency: parsed.data.currency,
          merchant_count: parsed.data.merchant_count,
        },
      });

      if (!approved) {
        return {
          ok: true,
          approved: false,
          status: "cancelled_by_user",
        };
      }

      return {
        ok: true,
        approved: true,
        status: "confirmed",
        plan_summary: parsed.data.plan_summary,
      };
    },
  });

  const getReplenishmentCadence = tool({
    name: "get_replenishment_cadence",
    description:
      "Compute deterministic replenishment cadence (weekly, biweekly, monthly, irregular), next expected purchase date, and due-soon/overdue status for a canonical item.",
    inputSchema: GetReplenishmentCadenceInputSchema,
    callback: async (rawInput) => {
      const parsed = GetReplenishmentCadenceInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      return runAuditedBridgeCall(
        "get_replenishment_cadence",
        deps.auditLogger,
        async () => {
          const res = await deps.bridgeClient.post<JSONValue>(
            "/v1/analytics/cadence",
            parsed.data
          );
          if (!res.ok) {
            return {
              ok: false,
              errorCode: res.error_code,
              result: {
                ok: false,
                error_code: res.error_code,
                message: res.message,
              },
            };
          }
          return {
            ok: true,
            result: { ok: true, data: res.data },
          };
        }
      );
    },
  });

  const getHouseholdPreferences = tool({
    name: "get_household_preferences",
    description:
      "Retrieve persisted household preferences (preferred/excluded merchants, brand preferences, cadence overrides, budget rules, dietary notes) within bounded context limits.",
    inputSchema: GetHouseholdPreferencesInputSchema,
    callback: async (rawInput) => {
      const parsed = GetHouseholdPreferencesInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      const params = new URLSearchParams();
      if (parsed.data.pref_type) params.set("pref_type", parsed.data.pref_type);
      if (parsed.data.category_slug) {
        params.set("category_slug", parsed.data.category_slug);
      }
      if (parsed.data.canonical_item_id) {
        params.set("canonical_item_id", parsed.data.canonical_item_id);
      }
      params.set("limit", String(parsed.data.limit));

      return runAuditedBridgeCall(
        "get_household_preferences",
        deps.auditLogger,
        async () => {
          const res = await deps.bridgeClient.get<RawPreferenceListResult>(
            `/v1/preferences?${params.toString()}`
          );
          if (!res.ok) {
            return {
              ok: false,
              errorCode: res.error_code,
              result: {
                ok: false,
                error_code: res.error_code,
                message: res.message,
              },
            };
          }
          const compacted = compactPreferencesResult(res.data, deps.budgetLimits);
          return {
            ok: true,
            truncated: compacted.truncated,
            result: compacted as unknown as JSONValue,
          };
        }
      );
    },
  });

  const updateHouseholdPreference = tool({
    name: "update_household_preference",
    description:
      "Upsert or delete a persistent household preference after explicit Human-in-the-Loop (HITL) user confirmation.",
    inputSchema: UpdateHouseholdPreferenceInputSchema,
    callback: async (rawInput) => {
      const parsed = UpdateHouseholdPreferenceInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          ok: false,
          error_code: "VALIDATION_ERROR",
          message: parsed.error.message,
        };
      }

      const startedAt = performance.now();
      const summary =
        parsed.data.action === "delete"
          ? `Delete household preference '${parsed.data.pref_key}'`
          : `Save household preference '${parsed.data.pref_key}' (${parsed.data.pref_type})`;

      const approved = await deps.hitlPrompter({
        actionName: "update_household_preference",
        summary,
        details: {
          action: parsed.data.action,
          pref_key: parsed.data.pref_key,
          ...(parsed.data.pref_type ? { pref_type: parsed.data.pref_type } : {}),
        },
      });
      const hitlDurationMs = Math.round(performance.now() - startedAt);

      deps.auditLogger.record({
        timestamp: new Date().toISOString(),
        event_type: "hitl_decision",
        tool_name: "update_household_preference",
        status: approved ? "approved" : "rejected",
        duration_ms: hitlDurationMs,
        metadata: {
          action: parsed.data.action,
          pref_key: parsed.data.pref_key,
        },
      });

      if (!approved) {
        return {
          ok: true,
          approved: false,
          status: "cancelled",
        };
      }

      return runAuditedBridgeCall(
        "update_household_preference",
        deps.auditLogger,
        async () => {
          const res =
            parsed.data.action === "delete"
              ? await deps.bridgeClient.del<JSONValue>(
                  `/v1/preferences/${encodeURIComponent(parsed.data.pref_key)}`
                )
              : await deps.bridgeClient.post<JSONValue>("/v1/preferences", {
                  pref_key: parsed.data.pref_key,
                  pref_type: parsed.data.pref_type,
                  category_slug: parsed.data.category_slug ?? null,
                  canonical_item_id: parsed.data.canonical_item_id ?? null,
                  pref_value: parsed.data.pref_value,
                  notes: parsed.data.notes ?? null,
                });

          if (!res.ok) {
            return {
              ok: false,
              errorCode: res.error_code,
              result: {
                ok: false,
                error_code: res.error_code,
                message: res.message,
              },
            };
          }
          return {
            ok: true,
            result: {
              ok: true,
              approved: true,
              status: parsed.data.action === "delete" ? "deleted" : "saved",
              data: res.data,
            },
          };
        }
      );
    },
  });

  return {
    searchPriceEvidence,
    getPriceHistory,
    computeBasketSplit,
    flagPriceSpike,
    confirmBasketPlan,
    getReplenishmentCadence,
    getHouseholdPreferences,
    updateHouseholdPreference,
    all: [
      searchPriceEvidence,
      getPriceHistory,
      computeBasketSplit,
      flagPriceSpike,
      confirmBasketPlan,
      getReplenishmentCadence,
      getHouseholdPreferences,
      updateHouseholdPreference,
    ],
  };
}
