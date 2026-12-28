import { useEffect, useRef, useState, type FormEvent } from "react";
import type { MarketOpsClient } from "../api/client.ts";
import type { AgentAskResponse, AuditEvent } from "../api/types.ts";
import { MarkdownContent } from "./ai/markdown-content.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";

interface AgentHitlViewProps {
  client: MarketOpsClient;
}

interface PromptPreset {
  readonly label: string;
  readonly prompt: string;
  readonly mode: "read_only" | "hitl_gated";
}

interface ConversationTurn {
  readonly id: string;
  readonly prompt: string;
  readonly response: AgentAskResponse;
  readonly decisionNote: string | null;
}

const PROMPT_PRESETS: ReadonlyArray<PromptPreset> = [
  {
    label: "Compare Yerba Mate",
    prompt: "Compare yerba mate prices across merchants and flag any spike.",
    mode: "read_only",
  },
  {
    label: "Check Milk Cadence",
    prompt: "When should I buy Whole Milk UHT next and what is its rolling baseline?",
    mode: "read_only",
  },
  {
    label: "Plan & Confirm Basket",
    prompt: "Split my weekly basket for 2L Whole Milk UHT and 1kg Yerba Mate and confirm the plan.",
    mode: "hitl_gated",
  },
  {
    label: "Save Preferred Merchant",
    prompt: "Save Tienda Inglesa as my preferred merchant for groceries.",
    mode: "hitl_gated",
  },
];

const AUTONOMOUS_TOOLS: ReadonlyArray<{ name: string; purpose: string }> = [
  { name: "search_price_evidence", purpose: "Hybrid RAG evidence lookup" },
  { name: "get_price_history", purpose: "Deterministic unit-price series" },
  { name: "compute_basket_split", purpose: "Multi-merchant cost optimizer" },
  { name: "flag_price_spike", purpose: "Rolling baseline anomaly check" },
  { name: "get_replenishment_cadence", purpose: "Purchase interval & due status" },
  { name: "get_household_preferences", purpose: "Read saved household rules" },
];

const HITL_GATED_TOOLS: ReadonlyArray<{ name: string; purpose: string }> = [
  { name: "confirm_basket_plan", purpose: "Commit final multi-store plan" },
  { name: "update_household_preference", purpose: "Persist preference changes" },
];

type AgentHudState =
  | "ready"
  | "running"
  | "awaiting_hitl"
  | "completed"
  | "rejected";

function getHudMeta(
  loading: boolean,
  response: AgentAskResponse | null,
  decisionNote: string | null
): { state: AgentHudState; label: string; dotClass: string; badgeClass: string } {
  if (loading) {
    return {
      state: "running",
      label: "Thinking & Executing Tools",
      dotClass: "bg-sky-500 animate-pulse",
      badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
    };
  }
  if (response?.status === "awaiting_hitl") {
    return {
      state: "awaiting_hitl",
      label: "Paused at HITL Gate",
      dotClass: "bg-amber-500 animate-pulse",
      badgeClass: "border-amber-300 bg-amber-50 text-amber-900",
    };
  }
  if (decisionNote?.includes("rejected")) {
    return {
      state: "rejected",
      label: "Action Cancelled by Human",
      dotClass: "bg-rose-500",
      badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
    };
  }
  if (response?.status === "completed") {
    return {
      state: "completed",
      label: "Verified & Completed",
      dotClass: "bg-emerald-500",
      badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  return {
    state: "ready",
    label: "Ready for Instructions",
    dotClass: "bg-emerald-500",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
  };
}

function getPipelineStageIndex(hudState: AgentHudState): number {
  switch (hudState) {
    case "ready":
      return 0;
    case "running":
      return 2;
    case "awaiting_hitl":
      return 3;
    case "completed":
    case "rejected":
      return 4;
  }
}

function sumAuditDurationMs(events: ReadonlyArray<AuditEvent>): number {
  return events.reduce((acc, ev) => acc + ev.duration_ms, 0);
}

function formatPayloadValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

export function AgentHitlView({ client }: AgentHitlViewProps) {
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [response, setResponse] = useState<AgentAskResponse | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string>("");
  const [decisionNote, setDecisionNote] = useState<string | null>(null);
  const [history, setHistory] = useState<ConversationTurn[]>([]);
  const [copiedTraceId, setCopiedTraceId] = useState<string | null>(null);
  const [showScopeDetails, setShowScopeDetails] = useState(false);
  const feedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [response, decisionNote, loading]);

  const hud = getHudMeta(loading, response, decisionNote);
  const activeStage = getPipelineStageIndex(hud.state);
  const pipelineStages = [
    "Intent & Guardrails",
    "Hybrid RAG & Pricing",
    "HITL Safety Gate",
    "Verified Output",
  ];

  async function submitPrompt(rawPrompt: string) {
    const trimmed = rawPrompt.trim();
    if (!trimmed) {
      return;
    }

    setError(null);
    setDecisionNote(null);
    setLastPrompt(trimmed);
    setLoading(true);
    try {
      const res = await client.askAgent(trimmed);
      setResponse(res.data);
      if (res.data.status === "completed") {
        setHistory((prev) => [
          {
            id: `${res.data.traceId}-${prev.length + 1}`,
            prompt: trimmed,
            response: res.data,
            decisionNote: null,
          },
          ...prev,
        ]);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleAsk(event: FormEvent) {
    event.preventDefault();
    await submitPrompt(prompt);
  }

  async function handleHitlDecision(requestId: string, approved: boolean) {
    setError(null);
    setLoading(true);
    try {
      const res = await client.resolveHitl(requestId, approved);
      const note = approved
        ? "Action approved and executed."
        : "Action rejected and cancelled.";
      setResponse(res.data);
      setDecisionNote(note);
      if (res.data.status === "completed") {
        setHistory((prev) => [
          {
            id: `${res.data.traceId}-${prev.length + 1}`,
            prompt: lastPrompt || "HITL Resolution",
            response: res.data,
            decisionNote: note,
          },
          ...prev,
        ]);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  function handleClearSession() {
    setPrompt("");
    setResponse(null);
    setLastPrompt("");
    setDecisionNote(null);
    setError(null);
    setHistory([]);
  }

  async function handleCopyTrace(traceId: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(traceId);
        setCopiedTraceId(traceId);
        setTimeout(() => setCopiedTraceId(null), 1500);
      } catch {
        // Clipboard write unavailable or denied; ignore silently.
      }
    }
  }

  const activeAuditEvents =
    response?.status === "completed" ? response.auditEvents : [];
  const totalToolMs = sumAuditDurationMs(activeAuditEvents);

  return (
    <section aria-labelledby="agent-heading" className="space-y-6">
      {/* Hero Banner + Live Status HUD */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-6 text-white shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-300">
              <span>Strands Agent</span>
              <span aria-hidden="true">•</span>
              <span>Zero LLM Arithmetic</span>
              <span aria-hidden="true">•</span>
              <span>HITL Protected</span>
            </div>
            <h2 id="agent-heading" className="text-2xl font-bold tracking-tight text-white">
              Agent Assistant &amp; HITL Gate
            </h2>
            <p className="max-w-2xl text-sm text-slate-300">
              Speak human, see machine: ask the agent to search Hybrid RAG evidence, compute deterministic basket splits, or propose state changes. Mutating actions always pause for your explicit sign-off.
            </p>
          </div>

          {/* Live Status HUD */}
          <div className="flex flex-col items-start gap-2 lg:items-end">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-xs ${hud.badgeClass}`}
            >
              <span className={`h-2 w-2 rounded-full ${hud.dotClass}`} />
              <span>{hud.label}</span>
            </div>
            {history.length > 0 || response ? (
              <button
                type="button"
                onClick={handleClearSession}
                className="text-xs font-medium text-slate-300 underline decoration-slate-500 underline-offset-2 hover:text-white"
              >
                Reset Session
              </button>
            ) : null}
          </div>
        </div>

        {/* 4-Stage Observability Pipeline */}
        <ol
          aria-label="Agent execution pipeline"
          className="mt-5 grid grid-cols-2 gap-2 border-t border-white/10 pt-4 sm:grid-cols-4"
        >
          {pipelineStages.map((stage, idx) => {
            const stepNum = idx + 1;
            const isDone = activeStage > stepNum || (hud.state === "completed" && stepNum === 4);
            const isCurrent = activeStage === stepNum && hud.state !== "ready";
            return (
              <li
                key={stage}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                  isCurrent
                    ? "border-emerald-400/60 bg-emerald-500/20 text-white"
                    : isDone
                      ? "border-emerald-500/30 bg-emerald-950/60 text-emerald-200"
                      : "border-white/10 bg-white/5 text-slate-400"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    isCurrent
                      ? "bg-emerald-400 text-slate-950"
                      : isDone
                        ? "bg-emerald-600 text-white"
                        : "bg-white/10 text-slate-300"
                  }`}
                >
                  {isDone ? "✓" : stepNum}
                </span>
                <span className="truncate font-medium">{stage}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Main 2-Column Workspace: Command Canvas + Observability Side-Rail */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left / Primary Column: Scrollable Chat & Response Feed Above Composer */}
        <div className="flex flex-col gap-4 lg:col-span-8">
          {/* Scrollable Agent Conversation & Response Area */}
          <div
            ref={feedRef}
            aria-label="Agent conversation"
            className="max-h-[32rem] space-y-4 overflow-y-auto pr-1"
          >
            {/* Empty State Onboarding Card */}
            {!response && !loading ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center dark:border-slate-700 dark:bg-slate-900/50">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Ready to orchestrate your household market ops
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Enter a prompt below or pick a preset to inspect Hybrid RAG evidence, deterministic pricing, and HITL-protected actions.
                </p>
              </div>
            ) : null}

            {/* Previous Session Turns (chronological order above active response) */}
            {history.length > 1 ? (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Session History ({history.length - 1} earlier)
                </h3>
                <ul className="space-y-2">
                  {[...history.slice(1)].reverse().map((turn) => (
                    <li
                      key={turn.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    >
                      <div className="flex items-center justify-between gap-2 font-medium text-slate-900 dark:text-white">
                        <span className="truncate">{turn.prompt}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {turn.response.traceId}
                        </span>
                      </div>
                      {turn.response.status === "completed" ? (
                        <p className="mt-1 line-clamp-2 text-slate-600 dark:text-slate-400">
                          {turn.response.answer}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {decisionNote ? (
              <div
                role="status"
                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium ${
                  decisionNote.includes("rejected")
                    ? "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-200"
                    : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-200"
                }`}
              >
                <span>{decisionNote}</span>
                <span className="text-xs uppercase tracking-wider opacity-75">
                  Human Decision Recorded
                </span>
              </div>
            ) : null}

            {/* HITL Confirmation Gate (Controllability: Diff/Payload Preview + Sign-Off) */}
            {response?.status === "awaiting_hitl" ? (
              <div
                role="dialog"
                aria-label="HITL Confirmation Required"
                className="space-y-4 rounded-2xl border-2 border-amber-400 bg-gradient-to-b from-amber-50 to-white p-5 shadow-md dark:border-amber-500/80 dark:from-amber-950/40 dark:to-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 pb-3 dark:border-amber-800/60">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-950 dark:bg-amber-900 dark:text-amber-100">
                      HITL Confirmation Required
                    </span>
                    <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                      No state has been mutated yet
                    </span>
                  </div>
                  <span className="font-mono text-xs text-amber-900 dark:text-amber-200">
                    Trace ID: {response.traceId}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Proposed Action:{" "}
                    <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-xs text-amber-950 dark:bg-amber-900/70 dark:text-amber-100">
                      {response.action}
                    </span>
                  </p>
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {response.summary}
                  </p>
                </div>

                {/* Structured Key-Value Preview */}
                {Object.keys(response.payload).length > 0 ? (
                  <dl className="grid grid-cols-1 gap-2 rounded-xl border border-amber-200/80 bg-white p-3.5 sm:grid-cols-2 dark:border-amber-800/60 dark:bg-slate-900/80">
                    {Object.entries(response.payload).map(([key, val]) => (
                      <div key={key} className="space-y-0.5">
                        <dt className="font-mono text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          {key}
                        </dt>
                        <dd className="break-words text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {formatPayloadValue(val)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}

                <details className="rounded-xl border border-amber-200/70 bg-white/80 p-3 dark:border-amber-800/60 dark:bg-slate-900/60">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Inspect Raw Action Payload (JSON)
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-slate-100 dark:bg-slate-950">
                    {JSON.stringify(response.payload, null, 2)}
                  </pre>
                </details>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Request ID: {response.requestId}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleHitlDecision(response.requestId, false)}
                      className="rounded-xl border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/60"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleHitlDecision(response.requestId, true)}
                      className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Approve &amp; Execute
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Active Verified Response */}
            {response?.status === "completed" ? (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      Agent Response
                    </h3>
                    {response.auditEvents.length > 0 ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                        {response.auditEvents.length} tool
                        {response.auditEvents.length === 1 ? "" : "s"} • {totalToolMs}ms
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      Trace ID: {response.traceId}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyTrace(response.traceId)}
                      className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {copiedTraceId === response.traceId ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                {lastPrompt ? (
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                    <span className="font-semibold text-slate-700 dark:text-slate-100">Prompt:</span>{" "}
                    {lastPrompt}
                  </div>
                ) : null}

                <MarkdownContent
                  content={response.answer}
                  className="text-slate-800 dark:text-slate-200"
                />

                {response.auditEvents.length > 0 ? (
                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Tool Audit Trail ({response.auditEvents.length})
                    </p>
                    <ul className="space-y-1.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {response.auditEvents.map((ev, idx) => (
                        <li
                          key={`${ev.tool_name}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/70"
                        >
                          <span>
                            {ev.tool_name} — {ev.status} ({ev.duration_ms}ms)
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              ev.status === "ok"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                            }`}
                          >
                            {ev.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Prompt Composer + Quick-Start Presets (anchored below response stream) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <form onSubmit={handleAsk} className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                aria-label="Agent prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask e.g. Compare yerba mate prices and confirm basket plan..."
                className="flex-1 rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/15 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? "Running..." : "Ask Agent"}
              </button>
            </form>

            {/* Quick-Start Scope-Tagged Presets */}
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Try:
              </span>
              {PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={loading}
                  onClick={() => setPrompt(preset.prompt)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-600 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-200"
                >
                  <span>{preset.label}</span>
                  <span
                    className={`rounded px-1 py-0.5 text-[10px] font-semibold uppercase ${
                      preset.mode === "hitl_gated"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                        : "bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {preset.mode === "hitl_gated" ? "HITL" : "Read"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Side-Rail: Observability & Scope Transparency */}
        <aside
          aria-label="Agent Observability and Scope"
          className="space-y-4 lg:col-span-4"
        >
          {/* Decision Log / Telemetry Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Live Execution Telemetry
              </h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {activeAuditEvents.length} calls
              </span>
            </div>
            {activeAuditEvents.length > 0 ? (
              <div className="mt-3 space-y-2">
                {activeAuditEvents.map((ev, idx) => (
                  <div
                    key={`rail-${ev.tool_name}-${idx}`}
                    className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {ev.tool_name}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {ev.duration_ms}ms
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{ev.event_type}</span>
                      <span className="uppercase">{ev.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Every bounded tool call, latency, and status appears here in real time after execution.
              </p>
            )}
          </div>

          {/* Scope Transparency Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Agent Scope &amp; Guardrails
              </h3>
              <button
                type="button"
                onClick={() => setShowScopeDetails((prev) => !prev)}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
              >
                {showScopeDetails ? "Hide tools" : "View tools"}
              </button>
            </div>

            <ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">6 Read-Only Tools:</strong>{" "}
                  RAG search, price history, spike detection, cadence, and basket math.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">2 HITL-Gated Actions:</strong>{" "}
                  Basket plan confirmation and preference writes require explicit approval.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-sky-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Prompt-Injection Defense:</strong>{" "}
                  Evidence snippets are sandboxed and bounded before reaching the model.
                </span>
              </li>
            </ul>

            {showScopeDetails ? (
              <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Autonomous (Read-Only)
                  </p>
                  <ul className="space-y-1">
                    {AUTONOMOUS_TOOLS.map((tool) => (
                      <li key={tool.name} className="text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                          {tool.name}
                        </span>{" "}
                        — {tool.purpose}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    HITL-Gated (Mutating)
                  </p>
                  <ul className="space-y-1">
                    {HITL_GATED_TOOLS.map((tool) => (
                      <li key={tool.name} className="text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                          {tool.name}
                        </span>{" "}
                        — {tool.purpose}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  );
}
