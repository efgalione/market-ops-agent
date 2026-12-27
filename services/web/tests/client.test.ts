import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarketOpsClient } from "../src/api/client.ts";
import { ApiClientError } from "../src/api/types.ts";

describe("createMarketOpsClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts to ingestion and agent endpoints and extracts X-Trace-Id", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ inserted_count: 2 }), {
          status: 200,
          headers: { "X-Trace-Id": "trace-abc" },
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createMarketOpsClient({
      ingestionBaseUrl: "http://127.0.0.1:8000",
      agentBaseUrl: "http://127.0.0.1:3001",
    });

    const ingest = await client.ingestText({ raw_text: "Yerba 1kg $245" });
    expect(ingest.traceId).toBe("trace-abc");
    expect(ingest.data.inserted_count).toBe(2);

    await client.searchEvidence({ query: "yerba", top_k: 5 });
    await client.getPriceHistory("Yerba Mate 1kg");
    await client.getPriceSpike("Yerba Mate 1kg");
    await client.getCadence("Yerba Mate 1kg");
    await client.computeBasketSplit({
      items: [{ canonical_name: "Yerba Mate 1kg", quantity: "1", unit: "kg" }],
      max_merchants: 2,
      currency: "UYU",
    });
    await client.askAgent("Compare yerba");
    await client.resolveHitl("req-1", true);

    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("maps HTTP 503 and network errors into ApiClientError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: "retriever not configured" }), {
          status: 503,
          headers: { "X-Trace-Id": "trace-503" },
        })
      )
    );

    const client = createMarketOpsClient({
      ingestionBaseUrl: "http://127.0.0.1:8000",
      agentBaseUrl: "http://127.0.0.1:3001",
    });

    await expect(client.getPriceHistory("Milk")).rejects.toMatchObject({
      name: "ApiClientError",
      status: 503,
      traceId: "trace-503",
      message: "retriever not configured",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("ECONNREFUSED"))
    );

    await expect(client.askAgent("Hi")).rejects.toBeInstanceOf(ApiClientError);
  });
});
