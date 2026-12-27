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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="ingest-heading" className="text-xl font-semibold text-slate-900">
            Ingest Receipt or Promo
          </h2>
          <p className="text-sm text-slate-600">
            Extract structured prices, normalize unit prices with exact Decimal math, and deduplicate via SHA-256 content hash.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRawText(SAMPLE_RECEIPT)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Load Sample Receipt
        </button>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Source Type</span>
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as SourceType)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="receipt">Receipt</option>
              <option value="promo">Promo</option>
              <option value="catalog">Catalog</option>
              <option value="manual">Manual</option>
            </select>
          </label>

          <label className="block text-sm">
            <span className="font-medium text-slate-700">Merchant (optional)</span>
            <input
              type="text"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g. Tienda Inglesa"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="font-medium text-slate-700">Valid From (optional)</span>
            <input
              type="date"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="font-medium text-slate-700">Valid To (optional)</span>
            <input
              type="date"
              value={validTo}
              onChange={(e) => setValidTo(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>
        </div>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Raw Receipt or Promo Text</span>
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste unstructured receipt lines or promotional text..."
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </label>

        {validationError ? (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {validationError}
          </p>
        ) : null}

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? "Ingesting..." : "Ingest Observation"}
          </button>
        </div>
      </form>

      {result ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Ingestion Summary — {result.merchant} ({result.source_type})
            </h3>
            {traceId ? (
              <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-700">
                Trace ID: {traceId}
              </span>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-emerald-50 p-3">
              <p className="text-xs font-medium text-emerald-800">Inserted</p>
              <p className="text-2xl font-bold text-emerald-900">
                {result.inserted_count}
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 p-3">
              <p className="text-xs font-medium text-amber-800">
                Skipped Duplicates
              </p>
              <p className="text-2xl font-bold text-amber-900">
                {result.skipped_duplicate_count}
              </p>
            </div>
            <div className="rounded-lg bg-slate-100 p-3">
              <p className="text-xs font-medium text-slate-700">Unresolved</p>
              <p className="text-2xl font-bold text-slate-900">
                {result.unresolved_count}
              </p>
            </div>
          </div>

          {result.observations.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Total</th>
                    <th className="px-3 py-2">Unit Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.observations.map((obs) => (
                    <tr key={obs.observation_id}>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {obs.canonical_name}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {obs.category_slug}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-800">
                        {obs.total_price} {obs.currency}
                      </td>
                      <td className="px-3 py-2 font-mono text-emerald-700">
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
    </section>
  );
}
