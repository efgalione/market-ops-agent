/**
 * Fetch wrapper for Gemini's OpenAI-compatible SSE endpoint.
 *
 * Gemini 2.5 Flash omits `index` on `delta.tool_calls` items in streaming
 * responses, which causes `@strands-agents/sdk/openai` to drop tool calls
 * with "received tool call with invalid index". This wrapper backfills
 * missing numeric `index` values on each SSE `data:` chunk.
 */

export function patchGeminiSseLine(line: string): string {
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
        delta?: {
          tool_calls?: Array<Record<string, unknown>>;
        };
      }>;
    };

    const toolCalls = parsed.choices?.[0]?.delta?.tool_calls;
    if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
      return line;
    }

    let modified = false;
    for (let i = 0; i < toolCalls.length; i += 1) {
      const tc = toolCalls[i];
      if (tc && typeof tc.index !== "number") {
        tc.index = i;
        modified = true;
      }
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
    let buffer = "";

    const transformed = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          if (lines.length > 0) {
            const patched = lines.map(patchGeminiSseLine).join("\n") + "\n";
            controller.enqueue(encoder.encode(patched));
          }
        },
        flush(controller) {
          buffer += decoder.decode();
          if (buffer.length > 0) {
            controller.enqueue(encoder.encode(patchGeminiSseLine(buffer)));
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
