import { useState, type FormEvent } from "react";
import type { MarketOpsClient } from "../api/client.ts";
import type { AgentAskResponse } from "../api/types.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";

interface AgentHitlViewProps {
  client: MarketOpsClient;
}

export function AgentHitlView({ client }: AgentHitlViewProps) {
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [response, setResponse] = useState<AgentAskResponse | null>(null);
  const [decisionNote, setDecisionNote] = useState<string | null>(null);

  async function handleAsk(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setDecisionNote(null);
    if (!prompt.trim()) {
      return;
    }

    setLoading(true);
    try {
      const res = await client.askAgent(prompt.trim());
      setResponse(res.data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleHitlDecision(requestId: string, approved: boolean) {
    setError(null);
    setLoading(true);
    try {
      const res = await client.resolveHitl(requestId, approved);
      setResponse(res.data);
      setDecisionNote(
        approved
          ? "Action approved and executed."
          : "Action rejected and cancelled."
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-labelledby="agent-heading" className="space-y-6">
      <div>
        <h2 id="agent-heading" className="text-xl font-semibold text-slate-900">
          Agent Assistant &amp; HITL Gate
        </h2>
        <p className="text-sm text-slate-600">
          Ask the Strands Agent to compare prices or plan a basket. Mutating actions pause for explicit approval.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <form
        onSubmit={handleAsk}
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row"
      >
        <input
          type="text"
          aria-label="Agent prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask e.g. Compare yerba mate prices and confirm basket plan..."
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {loading ? "Running..." : "Ask Agent"}
        </button>
      </form>

      {decisionNote ? (
        <div
          role="status"
          className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
        >
          {decisionNote}
        </div>
      ) : null}

      {response?.status === "awaiting_hitl" ? (
        <div
          role="dialog"
          aria-label="HITL Confirmation Required"
          className="space-y-4 rounded-xl border-2 border-amber-400 bg-amber-50 p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-900">
              HITL Confirmation Required
            </span>
            <span className="font-mono text-xs text-amber-800">
              Trace ID: {response.traceId}
            </span>
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Action: <span className="font-mono">{response.action}</span>
            </p>
            <p className="text-sm text-slate-800">{response.summary}</p>
          </div>

          <pre className="overflow-x-auto rounded-lg bg-white/80 p-3 font-mono text-xs text-slate-800">
            {JSON.stringify(response.payload, null, 2)}
          </pre>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleHitlDecision(response.requestId, false)}
              className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              Reject
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleHitlDecision(response.requestId, true)}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Approve &amp; Execute
            </button>
          </div>
        </div>
      ) : null}

      {response?.status === "completed" ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Agent Response
            </h3>
            <span className="rounded bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-700">
              Trace ID: {response.traceId}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
            {response.answer}
          </p>
          {response.auditEvents.length > 0 ? (
            <div className="border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Tool Audit Trail ({response.auditEvents.length})
              </p>
              <ul className="space-y-1 font-mono text-xs text-slate-600">
                {response.auditEvents.map((ev, idx) => (
                  <li key={`${ev.tool_name}-${idx}`}>
                    {ev.tool_name} — {ev.status} ({ev.duration_ms}ms)
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
