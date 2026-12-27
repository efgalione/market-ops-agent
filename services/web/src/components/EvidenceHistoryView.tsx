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

  return (
    <section aria-labelledby="evidence-heading" className="space-y-6">
      <div>
        <h2 id="evidence-heading" className="text-xl font-semibold text-slate-900">
          Evidence Search &amp; Unit-Price History
        </h2>
        <p className="text-sm text-slate-600">
          Hybrid dense + lexical RAG search with deterministic rolling-window spike detection and replenishment cadence.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <form
        onSubmit={handleSearch}
        className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-2 lg:grid-cols-5"
      >
        <label className="block text-sm lg:col-span-2">
          <span className="font-medium text-slate-700">Search Query</span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. yerba mate, whole milk"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Category</span>
          <input
            type="text"
            value={categorySlug}
            onChange={(e) => setCategorySlug(e.target.value)}
            placeholder="e.g. alimento"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Merchant</span>
          <input
            type="text"
            value={merchantFilter}
            onChange={(e) => setMerchantFilter(e.target.value)}
            placeholder="e.g. Disco"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </label>

        <div className="flex items-end gap-2">
          <label className="block w-20 text-sm">
            <span className="font-medium text-slate-700">Top K</span>
            <input
              type="number"
              min={1}
              max={20}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={searchLoading}
            className="flex-1 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {searchLoading ? "Searching..." : "Search"}
          </button>
        </div>
      </form>

      {evidenceItems.length > 0 ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-base font-semibold text-slate-900">
            Retrieved Evidence ({evidenceItems.length})
          </h3>
          <ul className="divide-y divide-slate-100">
            {evidenceItems.map((item) => (
              <li
                key={item.document_id}
                className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {item.canonical_name}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                      {item.merchant}
                    </span>
                    <span className="font-mono text-xs font-semibold text-emerald-700">
                      {item.unit_price} {item.currency}/{item.canonical_unit}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{item.content}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadItemAnalytics(item.canonical_name)}
                  className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Inspect History
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block flex-1 text-sm">
            <span className="font-medium text-slate-700">
              Canonical Item Analytics
            </span>
            <input
              type="text"
              value={historyItemName}
              onChange={(e) => setHistoryItemName(e.target.value)}
              placeholder="Canonical item name"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>
          <button
            type="button"
            disabled={analyticsLoading}
            onClick={() => void loadItemAnalytics(historyItemName)}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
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
                    ? "bg-rose-100 text-rose-800"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {spike.is_spike
                  ? `PRICE SPIKE (+${spike.delta_pct ?? "?"}%)`
                  : `Price Status: ${spike.status}`}
              </span>
            ) : null}
            {cadence ? (
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-800">
                Cadence: {cadence.cadence_label} ({cadence.replenishment_status})
              </span>
            ) : null}
          </div>
        ) : null}

        {history ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Latest</p>
                <p className="font-mono text-base font-bold text-slate-900">
                  {history.latest_unit_price ?? "—"} {history.currency}/
                  {history.canonical_unit}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Min</p>
                <p className="font-mono text-base font-bold text-emerald-700">
                  {history.min_unit_price ?? "—"} {history.currency}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Average</p>
                <p className="font-mono text-base font-bold text-slate-900">
                  {history.avg_unit_price ?? "—"} {history.currency}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Max</p>
                <p className="font-mono text-base font-bold text-rose-700">
                  {history.max_unit_price ?? "—"} {history.currency}
                </p>
              </div>
            </div>

            {history.points.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Merchant</th>
                      <th className="px-3 py-2">Unit Price</th>
                      <th className="px-3 py-2">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.points.map((pt, idx) => (
                      <tr key={`${pt.observed_at}-${pt.merchant}-${idx}`}>
                        <td className="px-3 py-2 font-mono text-xs text-slate-600">
                          {pt.observed_at}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {pt.merchant}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-800">
                          {pt.unit_price} {pt.currency}/{pt.canonical_unit}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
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
    </section>
  );
}
