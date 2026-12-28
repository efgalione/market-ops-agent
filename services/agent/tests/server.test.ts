import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { Model, type BaseModelConfig, type StreamOptions } from "@strands-agents/sdk";
import { HttpHitlManager } from "../src/hooks/httpHitlGate.js";
import {
  createAgentHttpServer,
  dispatchAgentRequest,
  getAgentServerPort,
  type AgentHttpServerDeps,
} from "../src/server.js";

class FakeTextModel extends Model<BaseModelConfig> {
  private readonly replyText: string;

  constructor(replyText = "Mocked agent answer") {
    super();
    this.replyText = replyText;
  }

  getConfig(): BaseModelConfig {
    return { modelId: "fake-model" };
  }

  updateConfig(): void {}

  async *stream(_messages: unknown[], _options?: StreamOptions) {
    yield { type: "modelMessageStartEvent" as const, role: "assistant" as const };
    yield {
      type: "modelContentBlockStartEvent" as const,
      start: { type: "textBlock" as const },
    };
    yield {
      type: "modelContentBlockDeltaEvent" as const,
      delta: { type: "textDelta" as const, text: this.replyText },
    };
    yield { type: "modelContentBlockStopEvent" as const };
    yield {
      type: "modelMessageStopEvent" as const,
      stopReason: "endTurn" as const,
    };
  }
}

function makeDeps(replyText = "Milk is cheapest at Disco."): AgentHttpServerDeps {
  return {
    agentDeps: {
      model: new FakeTextModel(replyText),
      config: {
        apiBaseUrl: "http://127.0.0.1:8000",
        geminiModel: "gemini-2.5-flash",
        requestTimeoutMs: 1000,
        maxRetries: 0,
        retryBaseDelayMs: 10,
        contextMaxEvidenceItems: 5,
        contextMaxHistoryPoints: 10,
        contextMaxSnippetChars: 240,
      },
    },
    corsOrigins: ["http://localhost:5173"],
  };
}

describe("Agent HTTP server and async HITL", () => {
  it("prefers Railway PORT and falls back to AGENT_PORT and the local default", () => {
    expect(getAgentServerPort({ PORT: "8080", AGENT_PORT: "3001" })).toBe(8080);
    expect(getAgentServerPort({ AGENT_PORT: "3002" })).toBe(3002);
    expect(getAgentServerPort({})).toBe(3001);
    expect(() => getAgentServerPort({ PORT: "invalid" })).toThrow(
      "Invalid agent server port: invalid"
    );
  });

  it("serves /health, CORS preflight, and 404 for unknown routes", async () => {
    const manager = new HttpHitlManager();
    const deps = makeDeps();

    const preflight = await dispatchAgentRequest(
      {
        method: "OPTIONS",
        url: "/v1/agent/ask",
        headers: { origin: "http://localhost:5173" },
      },
      manager,
      deps
    );
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers["Access-Control-Allow-Origin"]).toBe(
      "http://localhost:5173"
    );

    const health = await dispatchAgentRequest(
      {
        method: "GET",
        url: "/health",
        headers: { origin: "http://localhost:5173", "x-trace-id": "trace-health" },
      },
      manager,
      deps
    );
    expect(health.statusCode).toBe(200);
    expect(health.headers["X-Trace-Id"]).toBe("trace-health");
    expect(health.body).toEqual({ status: "ok", hitlMode: "async" });

    const missing = await dispatchAgentRequest(
      { method: "GET", url: "/v1/unknown" },
      manager,
      deps
    );
    expect(missing.statusCode).toBe(404);
  });

  it("validates /v1/agent/ask and returns completed agent answer", async () => {
    const manager = new HttpHitlManager();
    const deps = makeDeps("Yerba costs 245 UYU/kg.");

    const invalidJson = await dispatchAgentRequest(
      { method: "POST", url: "/v1/agent/ask", rawBody: "{bad" },
      manager,
      deps
    );
    expect(invalidJson.statusCode).toBe(400);

    const emptyPrompt = await dispatchAgentRequest(
      {
        method: "POST",
        url: "/v1/agent/ask",
        rawBody: JSON.stringify({ prompt: "   " }),
      },
      manager,
      deps
    );
    expect(emptyPrompt.statusCode).toBe(422);

    const ok = await dispatchAgentRequest(
      {
        method: "POST",
        url: "/v1/agent/ask",
        rawBody: JSON.stringify({ prompt: "Compare yerba prices" }),
      },
      manager,
      deps
    );
    expect(ok.statusCode).toBe(200);
    const data = ok.body as {
      status: string;
      answer: string;
      traceId: string;
    };
    expect(data.status).toBe("completed");
    expect(data.answer).toContain("Yerba costs 245 UYU/kg.");
    expect(data.traceId).toBeTruthy();
  });

  it("validates /v1/agent/hitl/resolve and returns 404 for unknown requestId", async () => {
    const manager = new HttpHitlManager();
    const deps = makeDeps();

    const badJson = await dispatchAgentRequest(
      { method: "POST", url: "/v1/agent/hitl/resolve", rawBody: "{" },
      manager,
      deps
    );
    expect(badJson.statusCode).toBe(400);

    const badSchema = await dispatchAgentRequest(
      {
        method: "POST",
        url: "/v1/agent/hitl/resolve",
        rawBody: JSON.stringify({ requestId: "not-a-uuid", approved: true }),
      },
      manager,
      deps
    );
    expect(badSchema.statusCode).toBe(422);

    const unknown = await dispatchAgentRequest(
      {
        method: "POST",
        url: "/v1/agent/hitl/resolve",
        rawBody: JSON.stringify({ requestId: randomUUID(), approved: true }),
      },
      manager,
      deps
    );
    expect(unknown.statusCode).toBe(404);
  });

  it("pauses on HITL prompter and resumes when resolved", async () => {
    const manager = new HttpHitlManager();
    const prompter = manager.createPrompter();

    const firstOutcome = await manager.runWithPause("trace-hitl-1", async () => {
      const approved = await prompter({
        actionName: "confirm_basket_plan",
        summary: "Confirm 2-merchant basket",
        details: { total_cost: "450.00", currency: "UYU" },
      });
      return {
        answer: approved ? "Confirmed!" : "Cancelled!",
        auditEvents: [],
      };
    });

    expect(firstOutcome.status).toBe("awaiting_hitl");
    if (firstOutcome.status !== "awaiting_hitl") {
      throw new Error("Expected awaiting_hitl");
    }
    expect(firstOutcome.action).toBe("confirm_basket_plan");

    const resolved = await manager.resolve(firstOutcome.requestId, true);
    expect(resolved).toEqual({
      status: "completed",
      answer: "Confirmed!",
      traceId: "trace-hitl-1",
      auditEvents: [],
    });

    expect(await manager.resolve(firstOutcome.requestId, false)).toBeNull();
  });

  it("resolves pending HITL request through /v1/agent/hitl/resolve HTTP dispatch", async () => {
    const manager = new HttpHitlManager();
    const prompter = manager.createPrompter();
    const deps = makeDeps();

    const paused = await manager.runWithPause("trace-http-hitl", async () => {
      const approved = await prompter({
        actionName: "update_household_preference",
        summary: "Save preferred merchant Disco",
        details: { pref_key: "preferred_merchant" },
      });
      return { answer: approved ? "Saved" : "Rejected", auditEvents: [] };
    });
    expect(paused.status).toBe("awaiting_hitl");
    if (paused.status !== "awaiting_hitl") {
      throw new Error("Expected awaiting_hitl");
    }

    const resolved = await dispatchAgentRequest(
      {
        method: "POST",
        url: "/v1/agent/hitl/resolve",
        rawBody: JSON.stringify({ requestId: paused.requestId, approved: false }),
      },
      manager,
      deps
    );
    expect(resolved.statusCode).toBe(200);
    expect(resolved.headers["X-Trace-Id"]).toBe("trace-http-hitl");
    expect(resolved.body).toEqual({
      status: "completed",
      answer: "Rejected",
      traceId: "trace-http-hitl",
      auditEvents: [],
    });
  });

  it("handles createAgentHttpServer request/response streams and env CORS", async () => {
    process.env.CORS_ALLOW_ORIGINS = "http://localhost:5173, http://example.test";
    const server = createAgentHttpServer(makeDeps());

    const runMockHttp = (
      method: string,
      url: string,
      body?: string
    ): Promise<{ statusCode: number; rawBody: string }> =>
      new Promise((resolve) => {
        const reqStream = new PassThrough() as unknown as IncomingMessage;
        reqStream.method = method;
        reqStream.url = url;
        reqStream.headers = { origin: "http://example.test" };

        let statusCode = 0;
        let out = "";
        const resStream = {
          writeHead(code: number) {
            statusCode = code;
            return this;
          },
          end(chunk?: string | Buffer) {
            if (chunk) {
              out += chunk.toString();
            }
            resolve({ statusCode, rawBody: out });
          },
        } as unknown as ServerResponse;

        server.emit("request", reqStream, resStream);
        if (body !== undefined) {
          (reqStream as unknown as PassThrough).write(body);
        }
        (reqStream as unknown as PassThrough).end();
      });

    const health = await runMockHttp("GET", "/health");
    expect(health.statusCode).toBe(200);
    expect(JSON.parse(health.rawBody)).toEqual({ status: "ok", hitlMode: "async" });

    const preflight = await runMockHttp("OPTIONS", "/v1/agent/ask");
    expect(preflight.statusCode).toBe(204);

    const ask = await runMockHttp(
      "POST",
      "/v1/agent/ask",
      JSON.stringify({ prompt: "Check milk" })
    );
    expect(ask.statusCode).toBe(200);
    expect(JSON.parse(ask.rawBody).status).toBe("completed");

    delete process.env.CORS_ALLOW_ORIGINS;
    server.close();
  });
});
