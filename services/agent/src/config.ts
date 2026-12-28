/**
 * Environment-backed runtime configuration for the Market Ops Strands Agent.
 */
export interface AgentConfig {
  readonly apiBaseUrl: string;
  readonly geminiApiKey: string | undefined;
  readonly geminiModel: string;
  readonly requestTimeoutMs: number;
  readonly maxRetries: number;
  readonly retryBaseDelayMs: number;
  readonly contextMaxEvidenceItems: number;
  readonly contextMaxHistoryPoints: number;
  readonly contextMaxSnippetChars: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

/**
 * Load and normalize agent configuration from process environment variables.
 */
export function loadAgentConfig(
  env: NodeJS.ProcessEnv = process.env
): AgentConfig {
  const rawBaseUrl = env.AGENT_API_BASE_URL?.trim() || "http://127.0.0.1:8000";
  const apiBaseUrl = rawBaseUrl.replace(/\/+$/, "");

  const geminiApiKey = env.GEMINI_API_KEY?.trim() || undefined;
  const geminiModel =
    env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  return {
    apiBaseUrl,
    geminiApiKey,
    geminiModel,
    requestTimeoutMs: parsePositiveInt(env.REQUEST_TIMEOUT_MS, 10_000),
    maxRetries: parseNonNegativeInt(env.MAX_RETRIES, 2),
    retryBaseDelayMs: parsePositiveInt(env.RETRY_BASE_DELAY_MS, 200),
    contextMaxEvidenceItems: parsePositiveInt(
      env.CONTEXT_MAX_EVIDENCE_ITEMS,
      5
    ),
    contextMaxHistoryPoints: parsePositiveInt(
      env.CONTEXT_MAX_HISTORY_POINTS,
      15
    ),
    contextMaxSnippetChars: parsePositiveInt(
      env.CONTEXT_MAX_SNIPPET_CHARS,
      240
    ),
  };
}
