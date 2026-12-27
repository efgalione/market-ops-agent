import { useState, type FormEvent } from "react";
import type { MarketOpsClient } from "../api/client.ts";
import type {
  BasketSplitItemAllocation,
  BasketSplitItemInput,
  BasketSplitResult,
} from "../api/types.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";

interface MerchantAllocationGroup {
  merchant: string;
  subtotal: string;
  items: BasketSplitItemAllocation[];
}

function groupAllocationsByMerchant(
  allocations: BasketSplitItemAllocation[]
): MerchantAllocationGroup[] {
  const groups = new Map<
    string,
    { items: BasketSplitItemAllocation[]; subtotal: number }
  >();
  for (const item of allocations) {
    const numericCost = Number(item.estimated_cost) || 0;
    const existing = groups.get(item.merchant);
    if (existing) {
      existing.items.push(item);
      existing.subtotal += numericCost;
    } else {
      groups.set(item.merchant, {
        items: [item],
        subtotal: numericCost,
      });
    }
  }
  return Array.from(groups.entries()).map(([merchant, group]) => ({
    merchant,
    subtotal: group.subtotal.toFixed(2),
    items: group.items,
  }));
}

interface BasketSplitViewProps {
  client: MarketOpsClient;
}

const DEFAULT_ITEMS: BasketSplitItemInput[] = [
  { canonical_name: "Whole Milk UHT", quantity: "2", unit: "l" },
  { canonical_name: "Yerba Mate 1kg", quantity: "1", unit: "kg" },
];

export function BasketSplitView({ client }: BasketSplitViewProps) {
  const [items, setItems] = useState<BasketSplitItemInput[]>(DEFAULT_ITEMS);
  const [maxMerchants, setMaxMerchants] = useState(2);
  const [currency, setCurrency] = useState("UYU");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<BasketSplitResult | null>(null);

  function addRow() {
    setItems((prev) => [
      ...prev,
      { canonical_name: "", quantity: "1", unit: "unit" },
    ]);
  }

  function removeRow(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function updateRow(
    index: number,
    patch: Partial<BasketSplitItemInput>
  ) {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  }

  async function handleCompute(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const validItems = items.filter((item) => item.canonical_name.trim());
    if (validItems.length === 0) {
      return;
    }

    setLoading(true);
    try {
      const res = await client.computeBasketSplit({
        items: validItems.map((item) => ({
          ...item,
          canonical_name: item.canonical_name.trim(),
        })),
        max_merchants: maxMerchants,
        currency,
      });
      setResult(res.data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  const validItemCount = items.filter((i) => i.canonical_name.trim()).length;

  return (
    <section aria-labelledby="basket-heading" className="space-y-6">
      {/* Hero Banner + Live Status HUD */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-6 text-white shadow-sm dark:border-slate-800">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-300">
              <span>Decimal Precision</span>
              <span aria-hidden="true">•</span>
              <span>Multi-Merchant Optimizer</span>
              <span aria-hidden="true">•</span>
              <span>Zero LLM Math</span>
            </div>
            <h2 id="basket-heading" className="text-2xl font-bold tracking-tight text-white">
              Basket Split Optimizer
            </h2>
            <p className="max-w-2xl text-sm text-slate-300">
              Deterministic multi-merchant basket allocation computed on the backend with exact Decimal precision and single-store baseline comparison.
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 lg:items-end">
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
                  loading
                    ? "animate-pulse bg-sky-500"
                    : "bg-emerald-500"
                }`}
              />
              <span>
                {loading
                  ? "Optimizing Basket..."
                  : result
                    ? "Split Computed"
                    : "Ready to Optimize"}
              </span>
            </div>
          </div>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <form
            onSubmit={handleCompute}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="space-y-3">
              {items.map((item, index) => (
                <div
                  key={index}
                  className="grid gap-3 sm:grid-cols-12 sm:items-end"
                >
                  <label className="block text-sm sm:col-span-6">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Item</span>
                    <input
                      type="text"
                      value={item.canonical_name}
                      onChange={(e) =>
                        updateRow(index, { canonical_name: e.target.value })
                      }
                      placeholder="Canonical item name"
                      className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                    />
                  </label>

                  <label className="block text-sm sm:col-span-2">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Qty</span>
                    <input
                      type="text"
                      value={item.quantity}
                      onChange={(e) =>
                        updateRow(index, { quantity: e.target.value })
                      }
                      className="mt-1 block w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                    />
                  </label>

                  <label className="block text-sm sm:col-span-2">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Unit</span>
                    <select
                      value={item.unit}
                      onChange={(e) =>
                        updateRow(index, {
                          unit: e.target.value as BasketSplitItemInput["unit"],
                        })
                      }
                      className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="unit">unit</option>
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="l">l</option>
                      <option value="ml">ml</option>
                      <option value="pack">pack</option>
                    </select>
                  </label>

                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => removeRow(index)}
                      disabled={items.length <= 1}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-end gap-3">
                <button
                  type="button"
                  onClick={addRow}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  + Add Item
                </button>

                <label className="block text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Max Merchants</span>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={maxMerchants}
                    onChange={(e) => setMaxMerchants(Number(e.target.value))}
                    className="mt-1 block w-24 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>

                <label className="block text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Currency</span>
                  <input
                    type="text"
                    maxLength={3}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    className="mt-1 block w-24 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? "Optimizing..." : "Compute Split"}
              </button>
            </div>
          </form>

          {result ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Cost</p>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white">
                    {result.total_cost} {result.currency}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Single-Store Baseline
                  </p>
                  <p className="font-mono text-2xl font-bold text-slate-700 dark:text-slate-200">
                    {result.single_merchant_baseline?.total_cost ?? "—"} {result.currency}
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-xs dark:border-emerald-900/70 dark:bg-emerald-950/40">
                  <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                    Estimated Savings
                  </p>
                  <p className="font-mono text-2xl font-bold text-emerald-900 dark:text-emerald-200">
                    {result.estimated_savings ?? "0.00"} {result.currency}
                  </p>
                </div>
              </div>

              {result.uncovered_items.length > 0 ? (
                <div
                  role="status"
                  className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <span className="font-semibold">Unavailable items: </span>
                  {result.uncovered_items
                    .map(
                      (item) =>
                        item.canonical_name ?? item.canonical_item_id ?? "Unknown item"
                    )
                    .join(", ")}
                </div>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                {groupAllocationsByMerchant(result.allocations).map((group) => (
                  <div
                    key={group.merchant}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                      <h3 className="font-semibold text-slate-900 dark:text-white">
                        {group.merchant}
                      </h3>
                      <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                        {group.subtotal} {result.currency}
                      </span>
                    </div>
                    <ul className="space-y-2 text-sm">
                      {group.items.map((line, idx) => (
                        <li
                          key={`${line.canonical_name}-${idx}`}
                          className="flex items-center justify-between text-slate-700 dark:text-slate-300"
                        >
                          <span>
                            {line.canonical_name} ({line.requested_quantity}{" "}
                            {line.requested_unit})
                          </span>
                          <span className="font-mono text-slate-900 dark:text-slate-100">
                            {line.estimated_cost} {result.currency}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Right Side-Rail: Deterministic Optimizer Constraints */}
        <aside
          aria-label="Basket Optimizer Parameters"
          className="space-y-4 lg:col-span-4"
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Optimizer Constraints
            </h3>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <dt className="text-slate-500 dark:text-slate-400">Active Items</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">
                  {validItemCount}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <dt className="text-slate-500 dark:text-slate-400">Max Merchants Cap</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">
                  {maxMerchants}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <dt className="text-slate-500 dark:text-slate-400">Target Currency</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">
                  {currency || "UYU"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Deterministic Guarantees
            </h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Exact Decimal Math:</strong>{" "}
                  All unit conversions and totals are computed in Python Decimal, never by the LLM.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-sky-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Baseline Comparison:</strong>{" "}
                  Savings are benchmarked against the cheapest single-merchant basket.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">Transparent Gaps:</strong>{" "}
                  Missing observations are surfaced explicitly as unavailable items.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </section>
  );
}
