import { describe, expect, it, vi } from "vitest";
import {
  createGeminiCompatibleFetch,
  patchGeminiSseLine,
} from "../src/client/geminiFetch.js";

describe("Gemini SSE tool_call patcher", () => {
  it("backfills missing numeric index on delta.tool_calls and rewrites finish_reason=stop to tool_calls", () => {
    const state = { sawToolCalls: false };
    const toolLine =
      'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"{}","name":"search_price_evidence"},"id":"call_1","type":"function"}]}}]}';
    const stopLine = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}';

    const patchedTool = patchGeminiSseLine(toolLine, state);
    const patchedStop = patchGeminiSseLine(stopLine, state);

    const parsedTool = JSON.parse(patchedTool.slice(5).trim()) as {
      choices: Array<{ delta: { tool_calls: Array<{ index: number }> } }>;
    };
    const parsedStop = JSON.parse(patchedStop.slice(5).trim()) as {
      choices: Array<{ finish_reason: string }>;
    };

    expect(parsedTool.choices[0]?.delta.tool_calls[0]?.index).toBe(0);
    expect(parsedStop.choices[0]?.finish_reason).toBe("tool_calls");
  });

  it("leaves finish_reason=stop untouched when no tool calls occurred", () => {
    const state = { sawToolCalls: false };
    expect(patchGeminiSseLine("data: [DONE]", state)).toBe("data: [DONE]");
    const stopLine = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}';
    expect(patchGeminiSseLine(stopLine, state)).toBe(stopLine);
  });

  it("transforms text/event-stream responses and re-injects thought_signature on next request", async () => {
    const sseBody =
      'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_1","type":"function","extra_content":{"google":{"thought_signature":"sig_abc"}},"function":{"name":"get_price_history","arguments":"{}"}}]}}]}\n\n' +
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
      "data: [DONE]\n\n";

    let capturedSecondBody: string | undefined;
    let callCount = 0;

    const wrappedFetch = createGeminiCompatibleFetch(async (_input, init) => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(sseBody, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      capturedSecondBody = typeof init?.body === "string" ? init.body : undefined;
      return new Response('data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });

    const res1 = await wrappedFetch("https://example.test/chat/completions", {
      method: "POST",
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    const output = await res1.text();
    expect(output).toContain('"index":0');
    expect(output).toContain('"finish_reason":"tool_calls"');
    expect(output).toContain("data: [DONE]");

    await wrappedFetch("https://example.test/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        messages: [
          {
            role: "assistant",
            tool_calls: [
              { id: "call_1", type: "function", function: { name: "get_price_history", arguments: "{}" } },
            ],
          },
        ],
      }),
    });

    expect(capturedSecondBody).toContain('"thought_signature":"sig_abc"');
  });

  it("passes through non-SSE responses and flushes trailing SSE buffer", async () => {
    const baseFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response('data: {"choices":[{"finish_reason":"stop"}]}', {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      );

    const wrapped = createGeminiCompatibleFetch(baseFetch);
    const jsonResp = await wrapped("https://example.com", { method: "POST" });
    expect(await jsonResp.json()).toEqual({ ok: true });

    const sseResp = await wrapped("https://example.com", { method: "POST" });
    expect(await sseResp.text()).toContain('"finish_reason":"stop"');
  });
});
