import { Agent, type BaseModelConfig, type Model } from "@strands-agents/sdk";
import { OpenAIModel } from "@strands-agents/sdk/openai";
import { BridgeClient } from "./client/bridgeClient.js";
import { createGeminiCompatibleFetch } from "./client/geminiFetch.js";
import { loadAgentConfig, type AgentConfig } from "./config.js";
import { AuditLogger, type AuditSink } from "./hooks/auditHook.js";
import { createCliHitlPrompter, type HitlPrompter } from "./hooks/hitlGate.js";
import { SYSTEM_PROMPT_V2 } from "./prompts/system.js";
import { createMarketOpsTools } from "./tools/index.js";

export interface MarketOpsAgentDeps {
  readonly config?: AgentConfig;
  readonly bridgeClient?: BridgeClient;
  readonly model?: Model<BaseModelConfig>;
  readonly hitlPrompter?: HitlPrompter;
  readonly auditSink?: AuditSink;
  readonly printer?: boolean;
}

const GEMINI_OPENAI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/";

export function createDefaultGeminiModel(config: AgentConfig): OpenAIModel {
  if (!config.geminiApiKey) {
    throw new Error(
      "GEMINI_API_KEY is required when no custom model instance is provided."
    );
  }

  return new OpenAIModel({
    apiKey: config.geminiApiKey,
    modelId: config.geminiModel,
    clientConfig: {
      baseURL: GEMINI_OPENAI_BASE_URL,
      fetch: createGeminiCompatibleFetch(),
    },
  });
}

export function createMarketOpsAgent(deps: MarketOpsAgentDeps = {}) {
  const config = deps.config ?? loadAgentConfig();
  const bridgeClient =
    deps.bridgeClient ??
    new BridgeClient({
      baseUrl: config.apiBaseUrl,
      timeoutMs: config.requestTimeoutMs,
      maxRetries: config.maxRetries,
      retryBaseDelayMs: config.retryBaseDelayMs,
    });

  const auditLogger = new AuditLogger(deps.auditSink);
  const hitlPrompter = deps.hitlPrompter ?? createCliHitlPrompter();

  const tools = createMarketOpsTools({
    bridgeClient,
    auditLogger,
    hitlPrompter,
    budgetLimits: {
      maxEvidenceItems: config.contextMaxEvidenceItems,
      maxHistoryPoints: config.contextMaxHistoryPoints,
      maxSnippetChars: config.contextMaxSnippetChars,
    },
  });

  const model = deps.model ?? createDefaultGeminiModel(config);

  const agent = new Agent({
    model,
    tools: tools.all,
    systemPrompt: SYSTEM_PROMPT_V2,
    printer: deps.printer ?? false,
  });

  return {
    agent,
    tools,
    config,
    auditLogger,
  };
}
