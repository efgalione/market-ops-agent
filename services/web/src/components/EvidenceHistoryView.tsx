import { useState, type FormEvent } from "react";
import type { MarketOpsClient } from "../api/client.ts";
import type {
  CadenceResult,
  EvidenceItem,
  PriceHistoryResult,
  PriceSpikeResult,
} from "../api/types.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";

interface EvidenceHistoryViewProps {
  client: MarketOpsClient;
}

export function EvidenceHistoryView({ client }: EvidenceHistoryViewProps) {
  const [query, setQuery] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [merchantFilter, setMerchantFilter] = useState("");
  const [topK, setTopK] = useState(5);
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const [historyItemName, setHistoryItemName] = useState("Whole Milk UHT");
  const [history, setHistory] = useState<PriceHistoryResult | null>(null);
  const [spike, setSpike] = useState<PriceSpikeResult | null>(null);
  const [cadence, setCadence] = useState<CadenceResult | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const [error, setError] = useState<unknown>(null);

  async function handleSearch(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!query.trim()) {
      return;
    }

    setSearchLoading(true);
    try {
      const filters: { category_slugs?: string[]; merchants?: string[] } = {};
      if (categorySlug.trim()) {
        filters.category_slugs = [categorySlug.trim()];
      }
      if (merchantFilter.trim()) {
        filters.merchants = [merchantFilter.trim()];
      }
      const res = await client.searchEvidence({
        query: query.trim(),
        top_k: topK,
        ...(Object.keys(filters).length > 0 ? { filters } : {}),
      });
      setEvidenceItems(res.data.items);
    } catch (err) {
      setError(err);
    } finally {
      setSearchLoading(false);
    }
  }

  async function loadItemAnalytics(canonicalName: string) {
    setError(null);
    const trimmed = canonicalName.trim();
    if (!trimmed) {
      return;
    }
    setHistoryItemName(trimmed);
    setAnalyticsLoading(true);
    try {
      const [histRes, spikeRes, cadenceRes] = await Promise.all([
        client.getPriceHistory(trimmed),
        client.getPriceSpike(trimmed),
        client.getCadence(trimmed),
      ]);
      setHistory(histRes.data);
      setSpike(spikeRes.data);
      setCadence(cadenceRes.data);
    } catch (err) {
      setError(err);
    } finally {
      setAnalyticsLoading(false);
    }
  }

  const isBusy = searchLoading || analyticsLoading;

  return (
    <section aria-labelledby="evidence-heading" className="space-y-6">
      {/* Hero Banner + Live Status HUD */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-6 text-white shadow-sm dark:border-slate-800">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-300">
              <span>Hybrid Dense + Lexical RAG</span>
              <span aria-hidden="true">•</span>
              <span>RRF Ranking</span>
              <span aria-hidden="true">•</span>
              <span>Spike &amp; Cadence</span>
            </div>
            <h2 id="evidence-heading" className="text-2xl font-bold tracking-tight text-white">
              Evidence Search &amp; Unit-Price History
            </h2>
            <p className="max-w-2xl text-sm text-slate-300">
              Hybrid dense + lexical RAG search with deterministic rolling-window spike detection and replenishment cadence.
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 lg:items-end">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-xs ${
                isBusy
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : evidenceItems.length > 0 || history
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-slate-100 text-slate-700"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isBusy ? "animate-pulse bg-sky-500" : "bg-emerald-500"
                }`}
              />
              <span>
                {searchLoading
                  ? "Searching Evidence..."
                  : analyticsLoading
                    ? "Loading Analytics..."
                    : evidenceItems.length > 0 || history
                      ? "Evidence & Analytics Loaded"
                      : "Ready to Search"}
              </span>
            </div>
          </div>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <form
            onSubmit={handleSearch}
            className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900"
          >
            <label className="block text-sm sm:col-span-12 lg:col-span-5">
              <span className="font-medium text-slate-700 dark:text-slate-300">Search Query</span>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. yerba mate, whole milk"
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
              />
            </label>

            <label className="block text-sm sm:col-span-6 lg:col-span-3">
              <span className="font-medium text-slate-700 dark:text-slate-300">Category</span>
              <input
                type="text"
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value)}
                placeholder="e.g. alimento"
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
              />
            </label>

            <label className="block text-sm sm:col-span-6 lg:col-span-4">
              <span className="font-medium text-slate-700 dark:text-slate-300">Merchant</span>
              <input
                type="text"
                value={merchantFilter}
                onChange={(e) => setMerchantFilter(e.target.value)}
                placeholder="e.g. Disco"
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
              />
            </label>

            <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-3 sm:col-span-12 dark:border-slate-800">
              <label className="block w-24 shrink-0 text-sm">
                <span className="whitespace-nowrap font-medium text-slate-700 dark:text-slate-300">
                  Top K
                </span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                />
              </label>
              <button
                type="submit"
                disabled={searchLoading}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {searchLoading ? "Searching..." : "Search"}
              </button>
            </div>
          </form>

          {evidenceItems.length > 0 ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Retrieved Evidence ({evidenceItems.length})
              </h3>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {evidenceItems.map((item) => (
                  <li
                    key={item.document_id}
                    className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {item.canonical_name}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {item.merchant}
                        </span>
                        <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          {item.unit_price} {item.currency}/{item.canonical_unit}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300">{item.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadItemAnalytics(item.canonical_name)}
                      className="shrink-0 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Inspect History
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-end gap-3">
              <label className="block flex-1 text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Canonical Item Analytics
                </span>
                <input
                  type="text"
                  value={historyItemName}
                  onChange={(e) => setHistoryItemName(e.target.value)}
                  placeholder="Canonical item name"
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                />
              </label>
              <button
                type="button"
                disabled={analyticsLoading}
                onClick={() => void loadItemAnalytics(historyItemName)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-700"
              >
                {analyticsLoading ? "Loading..." : "Load History & Spike"}
              </button>
            </div>

            {spike || cadence ? (
              <div className="flex flex-wrap items-center gap-3">
                {spike ? (
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                      spike.is_spike
                        ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
                        : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                    }`}
                  >
                    {spike.is_spike
                      ? `PRICE SPIKE (+${spike.delta_pct ?? "?"}%)`
                      : `Price Status: ${spike.status}`}
                  </span>
                ) : null}
                {cadence ? (
                  <span className="inline-flex items-center rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                    Cadence: {cadence.cadence_label} ({cadence.replenishment_status})
                  </span>
                ) : null}
              </div>
            ) : null}

            {history ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Latest</p>
                    <p className="font-mono text-base font-bold text-slate-900 dark:text-white">
                      {history.latest_unit_price ?? "—"} {history.currency}/
                      {history.canonical_unit}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Min</p>
                    <p className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                      {history.min_unit_price ?? "—"} {history.currency}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Average</p>
                    <p className="font-mono text-base font-bold text-slate-900 dark:text-white">
                      {history.avg_unit_price ?? "—"} {history.currency}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Max</p>
                    <p className="font-mono text-base font-bold text-rose-700 dark:text-rose-400">
                      {history.max_unit_price ?? "—"} {history.currency}
                    </p>
                  </div>
                </div>

                {history.points.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Merchant</th>
                          <th className="px-3 py-2">Unit Price</th>
                          <th className="px-3 py-2">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {history.points.map((pt, idx) => (
                          <tr key={`${pt.observed_at}-${pt.merchant}-${idx}`}>
                            <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-400">
                              {pt.observed_at}
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">
                              {pt.merchant}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                              {pt.unit_price} {pt.currency}/{pt.canonical_unit}
                            </td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                              {pt.source_type}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Right Side-Rail: RAG & Analytics Inspector */}
        <aside
          aria-label="RAG and Analytics Scope"
          className="space-y-4 lg:col-span-4"
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Retrieval &amp; Analytics Scope
            </h3>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <dt className="text-slate-500 dark:text-slate-400">Top K Budget</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">
                  {topK}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <dt className="text-slate-500 dark:text-slate-400">Retrieved Hits</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">
                  {evidenceItems.length}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <dt className="text-slate-500 dark:text-slate-400">Inspected Item</dt>
                <dd className="truncate font-semibold text-slate-900 dark:text-white">
                  {historyItemName || "—"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Hybrid RAG &amp; Time-Series Rules
            </h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">RRF Hybrid Fusion:</strong>{" "}
                  Combines pgvector dense similarity with PostgreSQL lexical ranking.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Rolling Spike Check:</strong>{" "}
                  Compares latest unit price against deterministic rolling baseline.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Cadence Engine:</strong>{" "}
                  Computes median purchase intervals and replenishment due status.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </section>
  );
}
