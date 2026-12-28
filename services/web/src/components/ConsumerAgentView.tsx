import { useRef, useState } from "react";
import type { MarketOpsClient } from "../api/client.ts";
import type {
  AgentAskResponse,
  AuditEvent,
} from "../api/types.ts";
import { AgentActivity } from "./ai/agent-activity.tsx";
import { AgentStatus } from "./ai/agent-status.tsx";
import { ApprovalCard } from "./ai/approval-card.tsx";
import { CostMeter } from "./ai/cost-meter.tsx";
import { MarkdownContent } from "./ai/markdown-content.tsx";
import { MessageBubble } from "./ai/message-bubble.tsx";
import { PromptInput } from "./ai/prompt-input.tsx";
import {
  GATE_STORAGE_KEYS,
  LinkedInGateModal,
  readStorage,
  writeStorage,
} from "./LinkedInGateModal.tsx";
import { Button } from "./ui/button.tsx";

interface ConsumerAgentViewProps {
  client: MarketOpsClient;
  onAdminUnlock?: () => void;
}

interface ChatMessage {
  id: number;
  role: "assistant" | "user";
  content: string;
}

type PendingHitlResponse = Extract<
  AgentAskResponse,
  { status: "awaiting_hitl" }
>;

type RetryAction =
  | { kind: "ask"; prompt: string }
  | { kind: "resolve"; approved: boolean };

interface ActivityLabelSpec {
  singular: string;
  plural: string;
  unit?: string;
}

const TOOL_LABELS: Readonly<Record<string, ActivityLabelSpec>> = {
  search_price_evidence: {
    singular: "Consulté precios disponibles",
    plural: "Consulté precios disponibles",
    unit: "búsquedas",
  },
  get_price_history: {
    singular: "Revisé cambios recientes de precios",
    plural: "Revisé cambios recientes de precios",
    unit: "consultas",
  },
  compute_basket_split: {
    singular: "Preparé un plan de compra",
    plural: "Preparé planes de compra",
    unit: "cálculos",
  },
  flag_price_spike: {
    singular: "Verifiqué variaciones inusuales de precios",
    plural: "Verifiqué variaciones inusuales de precios",
    unit: "revisiones",
  },
  get_replenishment_cadence: {
    singular: "Revisé cuándo te conviene reponer",
    plural: "Revisé cuándo te conviene reponer",
    unit: "consultas",
  },
  get_household_preferences: {
    singular: "Consulté tus preferencias de compra",
    plural: "Consulté tus preferencias de compra",
    unit: "consultas",
  },
  confirm_basket_plan: {
    singular: "Revisé el plan de compra",
    plural: "Revisé el plan de compra",
    unit: "veces",
  },
  update_household_preference: {
    singular: "Revisé una preferencia de compra",
    plural: "Revisé preferencias de compra",
    unit: "veces",
  },
};

const OUTCOME_LABELS: Readonly<Record<"approved" | "rejected", ActivityLabelSpec>> = {
  approved: {
    singular: "Cambio solicitado aprobado",
    plural: "Cambios solicitados aprobados",
  },
  rejected: {
    singular: "Cambio solicitado rechazado",
    plural: "Cambios solicitados rechazados",
  },
};

function formatActivityLabel(spec: ActivityLabelSpec, count: number): string {
  if (count <= 1) {
    return spec.singular;
  }
  return spec.unit
    ? `${spec.plural} (${count} ${spec.unit})`
    : `${spec.plural} (${count})`;
}

function getSafeActivity(events: ReadonlyArray<AuditEvent>) {
  const grouped = new Map<
    string,
    { spec: ActivityLabelSpec; count: number }
  >();

  for (const event of events) {
    const toolSpec = TOOL_LABELS[event.tool_name];
    if (!toolSpec) {
      continue;
    }

    let groupKey: string;
    let spec: ActivityLabelSpec;

    if (event.status === "approved" || event.status === "rejected") {
      groupKey = `outcome:${event.status}`;
      spec = OUTCOME_LABELS[event.status];
    } else if (event.status === "ok") {
      groupKey = `tool:${event.tool_name}`;
      spec = toolSpec;
    } else {
      continue;
    }

    const existing = grouped.get(groupKey);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(groupKey, { spec, count: 1 });
    }
  }

  return Array.from(grouped.entries()).map(([key, entry]) => ({
    id: key,
    label: formatActivityLabel(entry.spec, entry.count),
    status: "complete" as const,
  }));
}

function getShoppingCost(
  payload: Record<string, unknown>
): { amount: string; currency: string } | null {
  const amount =
    typeof payload.estimated_total === "string" &&
    payload.estimated_total.trim()
      ? payload.estimated_total
      : typeof payload.total_cost === "string" && payload.total_cost.trim()
        ? payload.total_cost
        : null;
  const currency =
    typeof payload.currency === "string" && payload.currency.trim()
      ? payload.currency
      : null;

  return amount && currency ? { amount, currency } : null;
}

function getApprovalTitle(action: string): string {
  switch (action) {
    case "confirm_basket_plan":
      return "Confirm this shopping plan?";
    case "update_household_preference":
      return "Confirm this preference change?";
    default:
      return "Approve this requested change?";
  }
}

export function ConsumerAgentView({
  client,
  onAdminUnlock,
}: ConsumerAgentViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<PendingHitlResponse | null>(null);
  const [activity, setActivity] = useState<
    ReturnType<typeof getSafeActivity>
  >([]);
  const [retryAction, setRetryAction] = useState<RetryAction | null>(null);
  const [askCount, setAskCount] = useState(
    () => Number(readStorage(GATE_STORAGE_KEYS.asks) ?? "0") || 0
  );
  const [isVerified, setIsVerified] = useState(
    () => readStorage(GATE_STORAGE_KEYS.verified) === "true"
  );
  const [isGateOpen, setIsGateOpen] = useState(false);
  const nextMessageId = useRef(0);

  function addMessage(role: ChatMessage["role"], content: string) {
    nextMessageId.current += 1;
    setMessages((current) => [
      ...current,
      { id: nextMessageId.current, role, content },
    ]);
  }

  function handleResponse(response: AgentAskResponse) {
    if (response.status === "awaiting_hitl") {
      setPendingAction(response);
      setActivity([]);
      return;
    }

    addMessage("assistant", response.answer);
    setPendingAction(null);
    setActivity(getSafeActivity(response.auditEvents));
  }

  async function askAgent(rawPrompt: string, retry = false) {
    const prompt = rawPrompt.trim();
    if (!prompt || isLoading || isResolving || pendingAction) {
      return;
    }

    if (!retry) {
      addMessage("user", prompt);
      const nextAsks = askCount + 1;
      setAskCount(nextAsks);
      writeStorage(GATE_STORAGE_KEYS.asks, String(nextAsks));
      if (!isVerified && nextAsks >= 2) {
        setIsGateOpen(true);
      }
    }
    setRetryAction(null);
    setActivity([]);
    setPendingAction(null);
    setIsLoading(true);

    try {
      const result = await client.askAgent(prompt);
      handleResponse(result.data);
    } catch {
      setRetryAction({ kind: "ask", prompt });
    } finally {
      setIsLoading(false);
    }
  }

  async function resolvePendingAction(approved: boolean) {
    if (!pendingAction || isResolving) {
      return;
    }

    setRetryAction(null);
    setIsResolving(true);
    try {
      const result = await client.resolveHitl(
        pendingAction.requestId,
        approved
      );
      handleResponse(result.data);
    } catch {
      setRetryAction({ kind: "resolve", approved });
    } finally {
      setIsResolving(false);
    }
  }

  function retryFailedStep() {
    if (retryAction?.kind === "ask") {
      void askAgent(retryAction.prompt, true);
    } else if (retryAction?.kind === "resolve") {
      void resolvePendingAction(retryAction.approved);
    }
  }

  const shoppingCost =
    pendingAction?.action === "confirm_basket_plan"
      ? getShoppingCost(pendingAction.payload)
      : null;

  return (
    <section
      aria-labelledby="consumer-heading"
      className="mx-auto flex max-w-3xl flex-col gap-5"
    >
      <header>
        <h2
          id="consumer-heading"
          className="text-2xl font-semibold tracking-tight"
        >
          Ask about your household shopping
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Get straightforward help with prices and when to restock.
        </p>
      </header>

      <div
        aria-label="Conversation"
        aria-live="polite"
        className="flex min-h-40 flex-col gap-3"
        role="log"
      >
        {messages.length === 0 ? (
          <MessageBubble from="assistant">
            What would you like help with today?
          </MessageBubble>
        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              from={message.role}
              className="max-w-full"
            >
              {message.role === "assistant" ? (
                <MarkdownContent content={message.content} />
              ) : (
                <p className="whitespace-pre-wrap break-words">
                  {message.content}
                </p>
              )}
            </MessageBubble>
          ))
        )}
      </div>

      {isLoading ? (
        <AgentStatus
          aria-live="polite"
          title="Checking your question"
          detail="The answer will appear here when it is ready."
        />
      ) : null}
      {isResolving ? (
        <AgentStatus
          aria-live="polite"
          title="Processing your choice"
          detail="The assistant is finishing this action."
        />
      ) : null}

      {pendingAction ? (
        <div className="flex flex-col gap-3">
          <ApprovalCard
            title={getApprovalTitle(pendingAction.action)}
            description={pendingAction.summary}
            disabled={isResolving}
            options={[
              {
                label: "Approve",
                value: "approve",
                description: "Continue with this change",
              },
              {
                label: "Do not approve",
                value: "reject",
                description: "Cancel this change",
              },
            ]}
            onDecision={(value) => {
              void resolvePendingAction(value === "approve");
            }}
          />
          {shoppingCost ? (
            <CostMeter
              amount={shoppingCost.amount}
              currency={shoppingCost.currency}
            />
          ) : null}
        </div>
      ) : null}

      {activity.length > 0 ? (
        <section aria-label="Qué revisé" className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Qué revisé
          </h3>
          <AgentActivity items={activity} />
        </section>
      ) : null}

      {retryAction ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <p>
            {retryAction.kind === "ask"
              ? "I could not answer that just now. Your question is still here."
              : "I could not record your choice. This action is still waiting for your decision."}
          </p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={retryFailedStep}
          >
            Try again
          </Button>
        </div>
      ) : null}

      <PromptInput
        disabled={isLoading || isResolving || pendingAction !== null}
        pending={isLoading}
        onSubmit={(prompt) => {
          void askAgent(prompt);
        }}
      />

      <LinkedInGateModal
        open={isGateOpen}
        onClose={() => setIsGateOpen(false)}
        onVerified={() => {
          setIsVerified(true);
          setIsGateOpen(false);
          writeStorage(GATE_STORAGE_KEYS.verified, "true");
          writeStorage(GATE_STORAGE_KEYS.admin, "true");
          onAdminUnlock?.();
        }}
      />
    </section>
  );
}
