import { describe, expect, it } from "vitest";
import {
  createGeminiCompatibleFetch,
  patchGeminiSseLine,
} from "../src/client/geminiFetch.js";

describe("Gemini SSE tool_call index patcher", () => {
  it("backfills missing numeric index on delta.tool_calls", () => {
    const rawLine =
      'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"{}","name":"search_price_evidence"},"id":"call_1","type":"function"}]}}]}';

    const patched = patchGeminiSseLine(rawLine);
    const parsed = JSON.parse(patched.slice(5).trim()) as {
      choices: Array<{ delta: { tool_calls: Array<{ index: number }> } }>;
    };

    expect(parsed.choices[0]?.delta.tool_calls[0]?.index).toBe(0);
  });

  it("leaves non-tool SSE lines and [DONE] untouched", () => {
    expect(patchGeminiSseLine("data: [DONE]")).toBe("data: [DONE]");
    const textLine = 'data: {"choices":[{"delta":{"content":"hello"}}]}';
    expect(patchGeminiSseLine(textLine)).toBe(textLine);
  });

  it("transforms text/event-stream responses in createGeminiCompatibleFetch", async () => {
    const sseBody =
      'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_1","type":"function","function":{"name":"get_price_history","arguments":"{}"}}]}}]}\n\n' +
      "data: [DONE]\n\n";

    const wrappedFetch = createGeminiCompatibleFetch(async () => {
      return new Response(sseBody, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });

    const res = await wrappedFetch("https://example.test/chat/completions");
    const output = await res.text();
    expect(output).toContain('"index":0');
    expect(output).toContain("data: [DONE]");
  });
});
