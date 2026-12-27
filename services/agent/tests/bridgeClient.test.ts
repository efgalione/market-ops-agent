import { describe, expect, it, vi } from "vitest";
import { BridgeClient } from "../src/client/bridgeClient.js";

describe("BridgeClient", () => {
  it("returns ok=true on 200 JSON response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    const client = new BridgeClient({
      baseUrl: "http://127.0.0.1:8000/",
      timeoutMs: 1000,
      maxRetries: 2,
      retryBaseDelayMs: 1,
      fetchFn: fetchMock,
      sleepFn: async () => {},
    });

    const result = await client.post<{ status: string }>("/v1/evidence/search", {
      query: "yerba",
    });

    expect(result).toEqual({
      ok: true,
      data: { status: "ok", items: [] },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries transient 503 errors up to maxRetries and returns BRIDGE_UNAVAILABLE", async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ detail: "db down" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      })
    );
    const sleepMock = vi.fn().mockResolvedValue(undefined);

    const client = new BridgeClient({
      baseUrl: "http://127.0.0.1:8000",
      timeoutMs: 1000,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      fetchFn: fetchMock,
      sleepFn: sleepMock,
    });

    const result = await client.post("/v1/analytics/price-history", {
      canonical_name: "yerba",
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleepMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      ok: false,
      error_code: "BRIDGE_UNAVAILABLE",
      status: 503,
      message: "db down",
    });
  });

  it("does not retry 404 ITEM_NOT_FOUND or 422 VALIDATION_ERROR", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "item not found" }), {
          status: 404,
          headers: { "content-type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "bad payload" }), {
          status: 422,
          headers: { "content-type": "application/json" },
        })
      );

    const client = new BridgeClient({
      baseUrl: "http://127.0.0.1:8000",
      timeoutMs: 1000,
      maxRetries: 2,
      retryBaseDelayMs: 1,
      fetchFn: fetchMock,
      sleepFn: async () => {},
    });

    const notFound = await client.post("/v1/analytics/price-history", {});
    const invalid = await client.post("/v1/evidence/search", {});

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(notFound).toEqual({
      ok: false,
      error_code: "ITEM_NOT_FOUND",
      status: 404,
      message: "item not found",
    });
    expect(invalid).toEqual({
      ok: false,
      error_code: "VALIDATION_ERROR",
      status: 422,
      message: "bad payload",
    });
  });

  it("maps TimeoutError to TIMEOUT after exhausting retries", async () => {
    const timeoutErr = new Error("The operation timed out");
    timeoutErr.name = "TimeoutError";

    const fetchMock = vi.fn().mockRejectedValue(timeoutErr);

    const client = new BridgeClient({
      baseUrl: "http://127.0.0.1:8000",
      timeoutMs: 50,
      maxRetries: 1,
      retryBaseDelayMs: 1,
      fetchFn: fetchMock,
      sleepFn: async () => {},
    });

    const result = await client.post("/v1/analytics/price-spike", {});

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      ok: false,
      error_code: "TIMEOUT",
      message: "The operation timed out",
    });
  });

  it("maps 400, 500, non-JSON error bodies, and network errors cleanly", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: { field: "bad" } }), {
          status: 400,
        })
      )
      .mockResolvedValueOnce(
        new Response("Internal Server Error", {
          status: 500,
          statusText: "Internal Error",
        })
      )
      .mockRejectedValueOnce(new Error("ECONNREFUSED"));

    const client = new BridgeClient({
      baseUrl: "http://127.0.0.1:8000",
      timeoutMs: 1000,
      maxRetries: 0,
      retryBaseDelayMs: 1,
      fetchFn: fetchMock,
      sleepFn: async () => {},
    });

    const badReq = await client.post("/v1/analytics/basket-split", {});
    expect(badReq).toEqual({
      ok: false,
      error_code: "BAD_REQUEST",
      status: 400,
      message: '{"field":"bad"}',
    });

    const serverErr = await client.post("/v1/analytics/basket-split", {});
    expect(serverErr).toEqual({
      ok: false,
      error_code: "UNEXPECTED_ERROR",
      status: 500,
      message: "Internal Error",
    });

    const netErr = await client.post("/v1/analytics/basket-split", {});
    expect(netErr).toEqual({
      ok: false,
      error_code: "BRIDGE_UNAVAILABLE",
      message: "ECONNREFUSED",
    });
  });

  it("supports GET and DELETE requests through the shared retry handler", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ count: 0, preferences: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deleted: true, pref_key: "k1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      );

    const client = new BridgeClient({
      baseUrl: "http://127.0.0.1:8000",
      timeoutMs: 1000,
      maxRetries: 0,
      retryBaseDelayMs: 1,
      fetchFn: fetchMock,
    });

    const getRes = await client.get("/v1/preferences?limit=10");
    const delRes = await client.del("/v1/preferences/k1");

    expect(getRes).toEqual({ ok: true, data: { count: 0, preferences: [] } });
    expect(delRes).toEqual({
      ok: true,
      data: { deleted: true, pref_key: "k1" },
    });
  });
});
