import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createMarketOpsAgent, type MarketOpsAgentDeps } from "./agent.js";
import type { AuditEvent } from "./hooks/auditHook.js";
import { HttpHitlManager } from "./hooks/httpHitlGate.js";

const AskRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
  })
  .strict();

const HitlResolveSchema = z
  .object({
    requestId: z.string().uuid(),
    approved: z.boolean(),
  })
  .strict();

export interface AgentHttpServerDeps {
  readonly agentDeps?: Omit<MarketOpsAgentDeps, "hitlPrompter" | "auditSink">;
  readonly corsOrigins?: readonly string[];
}

function getCorsOrigins(explicit?: readonly string[]): readonly string[] {
  if (explicit && explicit.length > 0) {
    return explicit;
  }
  const raw = process.env.CORS_ALLOW_ORIGINS?.trim();
  if (!raw) {
    return ["http://localhost:5173", "http://127.0.0.1:5173"];
  }
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export interface AgentHttpResponse {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

export async function dispatchAgentRequest(
  req: {
    method?: string | undefined;
    url?: string | undefined;
    headers?: Record<string, string | string[] | undefined> | undefined;
    rawBody?: string | undefined;
  },
  hitlManager: HttpHitlManager,
  deps: AgentHttpServerDeps = {}
): Promise<AgentHttpResponse> {
  const allowedOrigins = getCorsOrigins(deps.corsOrigins);
  const rawTrace = req.headers?.["x-trace-id"];
  const traceId =
    typeof rawTrace === "string" && rawTrace.trim().length > 0
      ? rawTrace.trim()
      : randomUUID();
  const originHeader =
    typeof req.headers?.origin === "string" ? req.headers.origin : undefined;

  const buildHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json; charset=utf-8",
      "X-Trace-Id": traceId,
      "Access-Control-Expose-Headers": "X-Trace-Id",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Trace-Id",
      ...extra,
    };
    if (originHeader && allowedOrigins.includes(originHeader)) {
      headers["Access-Control-Allow-Origin"] = originHeader;
    }
    return headers;
  };

  if (req.method === "OPTIONS") {
    return { statusCode: 204, headers: buildHeaders(), body: null };
  }

  const urlPath = (req.url ?? "/").split("?")[0];

  if (req.method === "GET" && urlPath === "/health") {
    return {
      statusCode: 200,
      headers: buildHeaders(),
      body: { status: "ok", hitlMode: "async" },
    };
  }

  if (req.method === "POST" && urlPath === "/v1/agent/ask") {
    let rawBody: unknown;
    try {
      const trimmed = (req.rawBody ?? "").trim();
      rawBody = trimmed ? (JSON.parse(trimmed) as unknown) : {};
    } catch {
      return {
        statusCode: 400,
        headers: buildHeaders(),
        body: { error_code: "INVALID_JSON", message: "Request body must be valid JSON." },
      };
    }

    const parsed = AskRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        statusCode: 422,
        headers: buildHeaders(),
        body: { error_code: "VALIDATION_ERROR", message: parsed.error.message },
      };
    }

    const auditEvents: AuditEvent[] = [];
    const { agent } = createMarketOpsAgent({
      ...deps.agentDeps,
      hitlPrompter: hitlManager.createPrompter(),
      auditSink: (event) => auditEvents.push(event),
    });

    try {
      const outcome = await hitlManager.runWithPause(traceId, async () => {
        const result = await agent.invoke(parsed.data.prompt);
        return {
          answer: String(result),
          auditEvents,
        };
      });
      return { statusCode: 200, headers: buildHeaders(), body: outcome };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Agent execution failed.";
      return {
        statusCode: 500,
        headers: buildHeaders(),
        body: { error_code: "AGENT_ERROR", message },
      };
    }
  }

  if (req.method === "POST" && urlPath === "/v1/agent/hitl/resolve") {
    let rawBody: unknown;
    try {
      const trimmed = (req.rawBody ?? "").trim();
      rawBody = trimmed ? (JSON.parse(trimmed) as unknown) : {};
    } catch {
      return {
        statusCode: 400,
        headers: buildHeaders(),
        body: { error_code: "INVALID_JSON", message: "Request body must be valid JSON." },
      };
    }

    const parsed = HitlResolveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        statusCode: 422,
        headers: buildHeaders(),
        body: { error_code: "VALIDATION_ERROR", message: parsed.error.message },
      };
    }

    const outcome = await hitlManager.resolve(
      parsed.data.requestId,
      parsed.data.approved
    );
    if (!outcome) {
      return {
        statusCode: 404,
        headers: buildHeaders(),
        body: {
          error_code: "HITL_REQUEST_NOT_FOUND",
          message: `No pending HITL request for id ${parsed.data.requestId}.`,
        },
      };
    }

    return {
      statusCode: 200,
      headers: { ...buildHeaders(), "X-Trace-Id": outcome.traceId },
      body: outcome,
    };
  }

  return {
    statusCode: 404,
    headers: buildHeaders(),
    body: { error_code: "NOT_FOUND", message: "Route not found." },
  };
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf-8");
}

export function createAgentHttpServer(deps: AgentHttpServerDeps = {}): Server {
  const hitlManager = new HttpHitlManager();

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const rawBody =
      req.method === "POST" || req.method === "PUT" || req.method === "PATCH"
        ? await readRawBody(req)
        : "";
    const response = await dispatchAgentRequest(
      {
        method: req.method,
        url: req.url,
        headers: req.headers,
        rawBody,
      },
      hitlManager,
      deps
    );
    res.writeHead(response.statusCode, response.headers);
    if (response.statusCode === 204) {
      res.end();
      return;
    }
    res.end(JSON.stringify(response.body));
  });
}

export function getAgentServerPort(env: NodeJS.ProcessEnv = process.env): number {
  const rawPort = env.PORT?.trim() || env.AGENT_PORT?.trim() || "3001";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid agent server port: ${rawPort}`);
  }
  return port;
}

export function startAgentServer(
  port = getAgentServerPort(),
  deps: AgentHttpServerDeps = {}
): Server {
  const server = createAgentHttpServer(deps);
  server.listen(port, "0.0.0.0", () => {
    process.stdout.write(`Market Ops Agent HTTP server listening on port ${port}\n`);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startAgentServer();
}
