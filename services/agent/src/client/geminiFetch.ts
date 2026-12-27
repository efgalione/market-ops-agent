/**
 * Fetch wrapper for Gemini's OpenAI-compatible SSE endpoint.
 *
 * Gemini 2.5 Flash's OpenAI-compatible endpoint has three quirks with `@strands-agents/sdk/openai`:
 * 1. It omits `index` on `delta.tool_calls` items (causing `received tool call with invalid index`).
 * 2. It emits `finish_reason: "stop"` instead of `"tool_calls"` after streaming tool calls,
 *    causing the Strands Agent loop to treat the turn as `endTurn` without executing tools.
 * 3. It returns `extra_content.google.thought_signature` on `tool_calls` and requires that exact
 *    `extra_content` to be echoed back on subsequent turns' assistant `tool_calls` messages.
 */

export interface GeminiSseStreamState {
  sawToolCalls: boolean;
}

export function patchGeminiSseLine(
  line: string,
  state: GeminiSseStreamState = { sawToolCalls: false },
  extraContentByToolCallId?: Map<string, unknown>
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
        if (!tc) continue;
        if (typeof tc.index !== "number") {
          tc.index = i;
          modified = true;
        }
        if (
          extraContentByToolCallId &&
          typeof tc.id === "string" &&
          tc.extra_content !== undefined
        ) {
          extraContentByToolCallId.set(tc.id, tc.extra_content);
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

export function injectThoughtSignaturesIntoRequest(
  body: BodyInit | null | undefined,
  extraContentByToolCallId: Map<string, unknown>
): BodyInit | null | undefined {
  if (typeof body !== "string" || extraContentByToolCallId.size === 0) {
    return body;
  }

  try {
    const parsed = JSON.parse(body) as {
      messages?: Array<{
        role?: string;
        tool_calls?: Array<Record<string, unknown>>;
      }>;
    };

    if (!Array.isArray(parsed.messages)) {
      return body;
    }

    let modified = false;
    for (const msg of parsed.messages) {
      if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          if (typeof tc.id === "string" && tc.extra_content === undefined) {
            const extra = extraContentByToolCallId.get(tc.id);
            if (extra !== undefined) {
              tc.extra_content = extra;
              modified = true;
            }
          }
        }
      }
    }

    return modified ? JSON.stringify(parsed) : body;
  } catch {
    return body;
  }
}

export function createGeminiCompatibleFetch(
  baseFetch: typeof fetch = fetch
): typeof fetch {
  const extraContentByToolCallId = new Map<string, unknown>();

  return async (input, init) => {
    const patchedBody = injectThoughtSignaturesIntoRequest(
      init?.body,
      extraContentByToolCallId
    );
    const nextInit: RequestInit | undefined =
      init && patchedBody !== undefined && patchedBody !== init.body
        ? { ...init, body: patchedBody }
        : init;

    const response = await baseFetch(input, nextInit);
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
              lines
                .map((l) =>
                  patchGeminiSseLine(l, state, extraContentByToolCallId)
                )
                .join("\n") + "\n";
            controller.enqueue(encoder.encode(patched));
          }
        },
        flush(controller) {
          buffer += decoder.decode();
          if (buffer.length > 0) {
            controller.enqueue(
              encoder.encode(
                patchGeminiSseLine(buffer, state, extraContentByToolCallId)
              )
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
