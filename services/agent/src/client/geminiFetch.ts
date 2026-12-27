/**
 * Fetch wrapper for Gemini's OpenAI-compatible SSE endpoint.
 *
 * Gemini's OpenAI-compatible streaming endpoint has two quirks with `@strands-agents/sdk/openai`:
 * 1. It omits `index` on `delta.tool_calls` items (causing `received tool call with invalid index`).
 * 2. It often emits `finish_reason: "stop"` instead of `"tool_calls"` after streaming tool calls,
 *    causing the Strands Agent loop to treat the turn as `endTurn` without executing tools.
 *
 * This wrapper backfills missing numeric `index` values and rewrites `finish_reason: "stop"`
 * to `"tool_calls"` whenever tool calls were emitted in the same SSE response.
 */

export interface GeminiSseStreamState {
  sawToolCalls: boolean;
}

export function patchGeminiSseLine(
  line: string,
  state: GeminiSseStreamState = { sawToolCalls: false }
): string {
  if (!line.startsWith("data:")) {
    return line;
  }
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") {
    return line;
  }

  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{
        finish_reason?: string | null;
        delta?: {
          tool_calls?: Array<Record<string, unknown>>;
        };
      }>;
    };

    const choice = parsed.choices?.[0];
    if (!choice) {
      return line;
    }

    let modified = false;
    const toolCalls = choice.delta?.tool_calls;
    if (Array.isArray(toolCalls) && toolCalls.length > 0) {
      state.sawToolCalls = true;
      for (let i = 0; i < toolCalls.length; i += 1) {
        const tc = toolCalls[i];
        if (tc && typeof tc.index !== "number") {
          tc.index = i;
          modified = true;
        }
      }
    }

    if (state.sawToolCalls && choice.finish_reason === "stop") {
      choice.finish_reason = "tool_calls";
      modified = true;
    }

    return modified ? `data: ${JSON.stringify(parsed)}` : line;
  } catch {
    return line;
  }
}

export function createGeminiCompatibleFetch(
  baseFetch: typeof fetch = fetch
): typeof fetch {
  return async (input, init) => {
    const response = await baseFetch(input, init);
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/event-stream") || !response.body) {
      return response;
    }

    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const state: GeminiSseStreamState = { sawToolCalls: false };
    let buffer = "";

    const transformed = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          if (lines.length > 0) {
            const patched =
              lines.map((l) => patchGeminiSseLine(l, state)).join("\n") + "\n";
            controller.enqueue(encoder.encode(patched));
          }
        },
        flush(controller) {
          buffer += decoder.decode();
          if (buffer.length > 0) {
            controller.enqueue(
              encoder.encode(patchGeminiSseLine(buffer, state))
            );
          }
        },
      })
    );

    return new Response(transformed, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}
