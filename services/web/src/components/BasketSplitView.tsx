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

  return (
    <section aria-labelledby="basket-heading" className="space-y-6">
      <div>
        <h2 id="basket-heading" className="text-xl font-semibold text-slate-900">
          Basket Split Optimizer
        </h2>
        <p className="text-sm text-slate-600">
          Deterministic multi-merchant basket allocation computed on the backend with Decimal precision.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <form
        onSubmit={handleCompute}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="space-y-3">
          {items.map((item, index) => (
            <div
              key={index}
              className="grid gap-3 sm:grid-cols-12 sm:items-end"
            >
              <label className="block text-sm sm:col-span-6">
                <span className="font-medium text-slate-700">Item</span>
                <input
                  type="text"
                  value={item.canonical_name}
                  onChange={(e) =>
                    updateRow(index, { canonical_name: e.target.value })
                  }
                  placeholder="Canonical item name"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-slate-700">Qty</span>
                <input
                  type="text"
                  value={item.quantity}
                  onChange={(e) =>
                    updateRow(index, { quantity: e.target.value })
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-slate-700">Unit</span>
                <select
                  value={item.unit}
                  onChange={(e) =>
                    updateRow(index, {
                      unit: e.target.value as BasketSplitItemInput["unit"],
                    })
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <button
              type="button"
              onClick={addRow}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              + Add Item
            </button>

            <label className="block text-sm">
              <span className="font-medium text-slate-700">Max Merchants</span>
              <input
                type="number"
                min={1}
                max={5}
                value={maxMerchants}
                onChange={(e) => setMaxMerchants(Number(e.target.value))}
                className="mt-1 block w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="block text-sm">
              <span className="font-medium text-slate-700">Currency</span>
              <input
                type="text"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="mt-1 block w-24 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? "Optimizing..." : "Compute Split"}
          </button>
        </div>
      </form>

      {result ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Total Cost</p>
              <p className="font-mono text-2xl font-bold text-slate-900">
                {result.total_cost} {result.currency}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Single-Store Baseline
              </p>
              <p className="font-mono text-2xl font-bold text-slate-700">
                {result.single_merchant_baseline?.total_cost ?? "—"} {result.currency}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 shadow-xs">
              <p className="text-xs font-medium text-emerald-800">
                Estimated Savings
              </p>
              <p className="font-mono text-2xl font-bold text-emerald-900">
                {result.estimated_savings ?? "0.00"} {result.currency}
              </p>
            </div>
          </div>

          {result.uncovered_items.length > 0 ? (
            <div
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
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
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="font-semibold text-slate-900">
                    {group.merchant}
                  </h3>
                  <span className="font-mono text-sm font-bold text-emerald-700">
                    {group.subtotal} {result.currency}
                  </span>
                </div>
                <ul className="space-y-2 text-sm">
                  {group.items.map((line, idx) => (
                    <li
                      key={`${line.canonical_name}-${idx}`}
                      className="flex items-center justify-between text-slate-700"
                    >
                      <span>
                        {line.canonical_name} ({line.requested_quantity}{" "}
                        {line.requested_unit})
                      </span>
                      <span className="font-mono text-slate-900">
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
    </section>
  );
}
