import { expect, test } from "@playwright/test";
import { AuditLogger, type AuditEvent } from "../src/hooks/auditHook.js";
import { BridgeClient } from "../src/client/bridgeClient.js";
import { createMarketOpsTools } from "../src/tools/index.js";

test.describe("RAG + Agent Bridge Integration E2E", () => {
  test("bridge health endpoint reports db and retriever configured", async ({
    request,
  }) => {
    const response = await request.get("/health");
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      db_configured: true,
      retriever_configured: true,
    });
  });

  test("agent tools execute RAG evidence search, analytics, and HITL gate against live bridge", async ({
    baseURL,
  }) => {
    const events: AuditEvent[] = [];
    const bridgeClient = new BridgeClient({
      baseUrl: baseURL ?? "http://127.0.0.1:8011",
      timeoutMs: 5000,
      maxRetries: 1,
      retryBaseDelayMs: 50,
    });

    const tools = createMarketOpsTools({
      bridgeClient,
      auditLogger: new AuditLogger((event) => events.push(event)),
      hitlPrompter: async () => true,
      budgetLimits: {
        maxEvidenceItems: 5,
        maxHistoryPoints: 10,
        maxSnippetChars: 240,
      },
    });

    const evidence = (await tools.searchPriceEvidence.invoke({
      query: "Whole Milk",
      top_k: 3,
    })) as {
      ok: boolean;
      returned_count: number;
      items: Array<{ canonical_name: string; evidence_snippet: string }>;
    };
    expect(evidence.ok).toBe(true);
    expect(evidence.returned_count).toBe(1);
    expect(evidence.items[0]?.canonical_name).toBe("Whole Milk UHT");
    expect(evidence.items[0]?.evidence_snippet).toMatch(
      /^<untrusted_evidence>.*<\/untrusted_evidence>$/
    );
    expect(
      evidence.items[0]?.evidence_snippet.match(/<\/untrusted_evidence>/g)
    ).toHaveLength(1);

    const history = (await tools.getPriceHistory.invoke({
      canonical_name: "Whole Milk UHT",
      as_of: "2026-12-26T12:00:00Z",
    })) as {
      ok: boolean;
      observation_count: number;
      latest_unit_price: string;
    };
    expect(history.ok).toBe(true);
    expect(history.observation_count).toBe(4);
    expect(history.latest_unit_price).toBe("52.0000");

    const split = (await tools.computeBasketSplit.invoke({
      items: [
        { canonical_name: "Whole Milk UHT", quantity: "2", unit: "l" },
        { canonical_name: "Long-Grain White Rice", quantity: "1", unit: "kg" },
      ],
      currency: "UYU",
      as_of: "2026-12-26T12:00:00Z",
    })) as { ok: boolean; data: { total_cost: string } };
    expect(split.ok).toBe(true);
    expect(split.data.total_cost).toBe("174.00");

    const spike = (await tools.flagPriceSpike.invoke({
      canonical_name: "Whole Milk UHT",
      as_of: "2026-12-26T12:00:00Z",
    })) as { ok: boolean; data: { status: string; is_spike: boolean } };
    expect(spike.ok).toBe(true);
    expect(spike.data.status).toBe("ok");
    expect(spike.data.is_spike).toBe(false);

    const cadence = (await tools.getReplenishmentCadence.invoke({
      canonical_name: "Whole Milk UHT",
      as_of: "2026-12-26T12:00:00Z",
    })) as { ok: boolean; data: { classification: string; effective_cadence_days: number } };
    expect(cadence.ok).toBe(true);
    expect(cadence.data.classification).toBe("weekly");
    expect(cadence.data.effective_cadence_days).toBe(10);

    const savedPref = (await tools.updateHouseholdPreference.invoke({
      action: "upsert",
      pref_key: "merchant.prefer.disco",
      pref_type: "preferred_merchant",
      pref_value: { merchant: "Disco" },
    })) as { ok: boolean; approved: boolean; status: string };
    expect(savedPref).toMatchObject({ ok: true, approved: true, status: "saved" });

    const listedPrefs = (await tools.getHouseholdPreferences.invoke({
      pref_type: "preferred_merchant",
      limit: 10,
    })) as { ok: boolean; returned_count: number };
    expect(listedPrefs.ok).toBe(true);
    expect(listedPrefs.returned_count).toBe(1);

    const confirmed = (await tools.confirmBasketPlan.invoke({
      plan_summary: "2L Milk at Disco + 1kg Rice at Tienda Inglesa",
      currency: "UYU",
      estimated_total: "174.00",
      merchant_count: 2,
    })) as { ok: boolean; approved: boolean; status: string };
    expect(confirmed).toEqual({
      ok: true,
      approved: true,
      status: "confirmed",
      plan_summary: "2L Milk at Disco + 1kg Rice at Tienda Inglesa",
    });

    expect(events.map((e) => `${e.tool_name}:${e.status}`)).toEqual([
      "search_price_evidence:ok",
      "get_price_history:ok",
      "compute_basket_split:ok",
      "flag_price_spike:ok",
      "get_replenishment_cadence:ok",
      "update_household_preference:approved",
      "update_household_preference:ok",
      "get_household_preferences:ok",
      "confirm_basket_plan:approved",
    ]);
  });
});
