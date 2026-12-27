import {
  ApiClientError,
  type AgentAskResponse,
  type BasketSplitItemInput,
  type BasketSplitResult,
  type CadenceResult,
  type EvidenceSearchRequest,
  type EvidenceSearchResult,
  type IngestRequest,
  type IngestResult,
  type PriceHistoryResult,
  type PriceSpikeResult,
} from "./types.ts";

export interface ApiClientConfig {
  ingestionBaseUrl: string;
  agentBaseUrl: string;
}

export function getDefaultApiConfig(): ApiClientConfig {
  return {
    ingestionBaseUrl:
      import.meta.env.VITE_INGESTION_API_URL ?? "/api/ingestion",
    agentBaseUrl: import.meta.env.VITE_AGENT_API_URL ?? "/api/agent",
  };
}

export interface TracedResponse<T> {
  data: T;
  traceId: string | null;
}

async function postJson<T>(
  url: string,
  body: unknown
): Promise<TracedResponse<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Network request failed";
    throw new ApiClientError(message, 0, null);
  }

  const traceId = response.headers.get("X-Trace-Id");
  const rawText = await response.text();
  let parsed: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const detail =
      (typeof parsed?.detail === "string" && parsed.detail) ||
      (typeof parsed?.message === "string" && parsed.message) ||
      `Request failed with status ${response.status}`;
    throw new ApiClientError(detail, response.status, traceId);
  }

  return {
    data: parsed as T,
    traceId,
  };
}

export function createMarketOpsClient(
  config: ApiClientConfig = getDefaultApiConfig()
) {
  return {
    ingestText(payload: IngestRequest): Promise<TracedResponse<IngestResult>> {
      return postJson<IngestResult>(
        `${config.ingestionBaseUrl}/v1/ingest`,
        payload
      );
    },

    searchEvidence(
      payload: EvidenceSearchRequest
    ): Promise<TracedResponse<EvidenceSearchResult>> {
      return postJson<EvidenceSearchResult>(
        `${config.ingestionBaseUrl}/v1/evidence/search`,
        payload
      );
    },

    getPriceHistory(
      canonicalName: string
    ): Promise<TracedResponse<PriceHistoryResult>> {
      return postJson<PriceHistoryResult>(
        `${config.ingestionBaseUrl}/v1/analytics/price-history`,
        { canonical_name: canonicalName }
      );
    },

    getPriceSpike(
      canonicalName: string
    ): Promise<TracedResponse<PriceSpikeResult>> {
      return postJson<PriceSpikeResult>(
        `${config.ingestionBaseUrl}/v1/analytics/price-spike`,
        { canonical_name: canonicalName }
      );
    },

    getCadence(canonicalName: string): Promise<TracedResponse<CadenceResult>> {
      return postJson<CadenceResult>(
        `${config.ingestionBaseUrl}/v1/analytics/cadence`,
        { canonical_name: canonicalName }
      );
    },

    computeBasketSplit(payload: {
      items: BasketSplitItemInput[];
      max_merchants: number;
      currency: string;
    }): Promise<TracedResponse<BasketSplitResult>> {
      return postJson<BasketSplitResult>(
        `${config.ingestionBaseUrl}/v1/analytics/basket-split`,
        payload
      );
    },

    askAgent(prompt: string): Promise<TracedResponse<AgentAskResponse>> {
      return postJson<AgentAskResponse>(
        `${config.agentBaseUrl}/v1/agent/ask`,
        { prompt }
      );
    },

    resolveHitl(
      requestId: string,
      approved: boolean
    ): Promise<TracedResponse<AgentAskResponse>> {
      return postJson<AgentAskResponse>(
        `${config.agentBaseUrl}/v1/agent/hitl/resolve`,
        { requestId, approved }
      );
    },
  };
}

export type MarketOpsClient = ReturnType<typeof createMarketOpsClient>;
