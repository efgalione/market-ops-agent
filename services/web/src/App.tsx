import { useMemo, useState } from "react";
import { createMarketOpsClient, type MarketOpsClient } from "./api/client.ts";
import { AgentHitlView } from "./components/AgentHitlView.tsx";
import { BasketSplitView } from "./components/BasketSplitView.tsx";
import { EvidenceHistoryView } from "./components/EvidenceHistoryView.tsx";
import { IngestView } from "./components/IngestView.tsx";

type TabId = "ingest" | "evidence" | "basket" | "agent";

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "ingest", label: "Ingest" },
  { id: "evidence", label: "Evidence & History" },
  { id: "basket", label: "Basket Split" },
  { id: "agent", label: "Agent & HITL" },
];

interface AppProps {
  client?: MarketOpsClient;
}

export function App({ client }: AppProps) {
  const [activeTab, setActiveTab] = useState<TabId>("ingest");
  const apiClient = useMemo(
    () => client ?? createMarketOpsClient(),
    [client]
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              Market Ops Agent
            </h1>
            <p className="text-xs text-slate-500">
              Household Grocery &amp; Pharmacy Price Intelligence
            </p>
          </div>
          <nav aria-label="Primary" className="flex flex-wrap gap-2">
            {TABS.map((tab) => {
              const isActive = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === "ingest" ? <IngestView client={apiClient} /> : null}
        {activeTab === "evidence" ? (
          <EvidenceHistoryView client={apiClient} />
        ) : null}
        {activeTab === "basket" ? <BasketSplitView client={apiClient} /> : null}
        {activeTab === "agent" ? <AgentHitlView client={apiClient} /> : null}
      </main>
    </div>
  );
}
