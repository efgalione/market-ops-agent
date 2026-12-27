import { useState, type FormEvent } from "react";
import type { MarketOpsClient } from "../api/client.ts";
import type { IngestResult, SourceType } from "../api/types.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";

interface IngestViewProps {
  client: MarketOpsClient;
}

const SAMPLE_RECEIPT =
  "Tienda Inglesa\nYerba Canarias 1kg - $245.00\nLeche Entera 1L - $58.00";

export function IngestView({ client }: IngestViewProps) {
  const [rawText, setRawText] = useState("");
  const [sourceType, setSourceType] = useState<SourceType>("receipt");
  const [merchant, setMerchant] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<IngestResult | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setValidationError(null);
    setError(null);

    if (!rawText.trim()) {
      setValidationError("Please enter receipt or promo text before ingesting.");
      return;
    }

    setLoading(true);
    try {
      const response = await client.ingestText({
        raw_text: rawText.trim(),
        source_type: sourceType,
        ...(merchant.trim() ? { merchant: merchant.trim() } : {}),
        ...(validFrom.trim() ? { valid_from: validFrom.trim() } : {}),
        ...(validTo.trim() ? { valid_to: validTo.trim() } : {}),
      });
      setResult(response.data);
      setTraceId(response.traceId);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-labelledby="ingest-heading" className="space-y-6">
      {/* Hero Banner + Live Status HUD */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-6 text-white shadow-sm dark:border-slate-800">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-300">
              <span>Haystack Pipeline</span>
              <span aria-hidden="true">•</span>
              <span>SHA-256 Idempotency</span>
              <span aria-hidden="true">•</span>
              <span>Decimal Normalization</span>
            </div>
            <h2 id="ingest-heading" className="text-2xl font-bold tracking-tight text-white">
              Ingest Receipt or Promo
            </h2>
            <p className="max-w-2xl text-sm text-slate-300">
              Extract structured prices, normalize unit prices with exact Decimal math, and deduplicate via SHA-256 content hash.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:flex-col lg:items-end">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-xs ${
                loading
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : result
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-slate-100 text-slate-700"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  loading ? "animate-pulse bg-sky-500" : "bg-emerald-500"
                }`}
              />
              <span>
                {loading
                  ? "Extracting & Normalizing..."
                  : result
                    ? "Ingestion Complete"
                    : "Ready to Ingest"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_RECEIPT)}
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Load Sample Receipt
            </button>
          </div>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-300">Source Type</span>
                <select
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value as SourceType)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="receipt">Receipt</option>
                  <option value="promo">Promo</option>
                  <option value="catalog">Catalog</option>
                  <option value="manual">Manual</option>
                </select>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-300">Merchant (optional)</span>
                <input
                  type="text"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="e.g. Tienda Inglesa"
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-300">Valid From (optional)</span>
                <input
                  type="date"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-300">Valid To (optional)</span>
                <input
                  type="date"
                  value={validTo}
                  onChange={(e) => setValidTo(e.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                />
              </label>
            </div>

            <label className="block text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-300">Raw Receipt or Promo Text</span>
              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste unstructured receipt lines or promotional text..."
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
              />
            </label>

            {validationError ? (
              <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-400">
                {validationError}
              </p>
            ) : null}

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? "Ingesting..." : "Ingest Observation"}
              </button>
            </div>
          </form>

          {result ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Ingestion Summary — {result.merchant} ({result.source_type})
                </h3>
                {traceId ? (
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Trace ID: {traceId}
                  </span>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/40">
                  <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Inserted</p>
                  <p className="text-2xl font-bold text-emerald-900 dark:text-emerald-200">
                    {result.inserted_count}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/40">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    Skipped Duplicates
                  </p>
                  <p className="text-2xl font-bold text-amber-900 dark:text-amber-200">
                    {result.skipped_duplicate_count}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Unresolved</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-white">
                    {result.unresolved_count}
                  </p>
                </div>
              </div>

              {result.observations.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2">Total</th>
                        <th className="px-3 py-2">Unit Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {result.observations.map((obs) => (
                        <tr key={obs.observation_id}>
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">
                            {obs.canonical_name}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {obs.category_slug}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                            {obs.total_price} {obs.currency}
                          </td>
                          <td className="px-3 py-2 font-mono text-emerald-700 dark:text-emerald-400">
                            {obs.normalized_price.unit_price} {obs.currency}/
                            {obs.normalized_price.canonical_unit}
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

        {/* Right Side-Rail: Pipeline Guarantees */}
        <aside
          aria-label="Ingestion Pipeline Details"
          className="space-y-4 lg:col-span-4"
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Ingestion Pipeline Stages
            </h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Strict Schema Extraction:</strong>{" "}
                  Structured JSON extraction with <code className="font-mono">extra=&quot;forbid&quot;</code>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">SHA-256 Deduplication:</strong>{" "}
                  Re-ingesting identical receipts skips duplicate observations safely.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-sky-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Unit Normalization:</strong>{" "}
                  Pack sizes and weights normalize deterministically to canonical units.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </section>
  );
}
