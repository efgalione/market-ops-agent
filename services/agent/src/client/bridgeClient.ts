/**
 * Resilient HTTP client for the Phase 3A FastAPI Analytics & RAG Bridge.
 */

export type BridgeErrorCode =
  | "BAD_REQUEST"
  | "ITEM_NOT_FOUND"
  | "VALIDATION_ERROR"
  | "BRIDGE_UNAVAILABLE"
  | "TIMEOUT"
  | "UNEXPECTED_ERROR";

export type BridgeResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly error_code: BridgeErrorCode;
      readonly status?: number;
      readonly message: string;
    };

export interface BridgeClientOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly retryBaseDelayMs: number;
  readonly fetchFn?: typeof fetch;
  readonly sleepFn?: (ms: number) => Promise<void>;
}

const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapStatusToErrorCode(status: number): BridgeErrorCode {
  if (status === 400) return "BAD_REQUEST";
  if (status === 404) return "ITEM_NOT_FOUND";
  if (status === 422) return "VALIDATION_ERROR";
  if (status === 503 || status === 502 || status === 504) {
    return "BRIDGE_UNAVAILABLE";
  }
  return "UNEXPECTED_ERROR";
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === "TimeoutError" || err.name === "AbortError";
}

async function extractErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
    if (body.detail !== undefined) {
      return JSON.stringify(body.detail);
    }
  } catch {
    // Fallback to HTTP status text when response body is not JSON.
  }
  return response.statusText || `HTTP ${response.status}`;
}

export class BridgeClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(options: BridgeClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs;
    this.maxRetries = options.maxRetries;
    this.retryBaseDelayMs = options.retryBaseDelayMs;
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
  }

  async get<TResponse>(path: string): Promise<BridgeResult<TResponse>> {
    return this.request<TResponse>("GET", path);
  }

  async post<TResponse>(
    path: string,
    payload: unknown
  ): Promise<BridgeResult<TResponse>> {
    return this.request<TResponse>("POST", path, payload);
  }

  async del<TResponse>(path: string): Promise<BridgeResult<TResponse>> {
    return this.request<TResponse>("DELETE", path);
  }

  private async request<TResponse>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    payload?: unknown
  ): Promise<BridgeResult<TResponse>> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const maxAttempts = this.maxRetries + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const headers: Record<string, string> = {
          accept: "application/json",
        };
        const init: RequestInit = {
          method,
          headers,
          signal: AbortSignal.timeout(this.timeoutMs),
        };
        if (payload !== undefined) {
          headers["content-type"] = "application/json";
          init.body = JSON.stringify(payload);
        }

        const response = await this.fetchFn(url, init);

        if (response.ok) {
          const data = (await response.json()) as TResponse;
          return { ok: true, data };
        }

        const detail = await extractErrorDetail(response);
        const errorCode = mapStatusToErrorCode(response.status);

        if (
          TRANSIENT_STATUS_CODES.has(response.status) &&
          attempt < maxAttempts
        ) {
          await this.sleepFn(this.retryBaseDelayMs * attempt);
          continue;
        }

        return {
          ok: false,
          error_code: errorCode,
          status: response.status,
          message: detail,
        };
      } catch (err) {
        const isTimeout = isAbortOrTimeoutError(err);
        if (attempt < maxAttempts) {
          await this.sleepFn(this.retryBaseDelayMs * attempt);
          continue;
        }
        return {
          ok: false,
          error_code: isTimeout ? "TIMEOUT" : "BRIDGE_UNAVAILABLE",
          message:
            err instanceof Error
              ? err.message
              : "Unknown network error contacting analytics bridge",
        };
      }
    }

    return {
      ok: false,
      error_code: "BRIDGE_UNAVAILABLE",
      message: "Exhausted bridge retry attempts",
    };
  }
}
