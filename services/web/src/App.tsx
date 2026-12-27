import { useEffect, useMemo, useState } from "react";
import { createMarketOpsClient, type MarketOpsClient } from "./api/client.ts";
import { AgentHitlView } from "./components/AgentHitlView.tsx";
import { BasketSplitView } from "./components/BasketSplitView.tsx";
import { ConsumerAgentView } from "./components/ConsumerAgentView.tsx";
import { EvidenceHistoryView } from "./components/EvidenceHistoryView.tsx";
import { IngestView } from "./components/IngestView.tsx";

type TabId = "agent" | "basket" | "ingest" | "evidence";
type AppMode = "consumer" | "admin";
type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "market-ops-theme";

const TABS: ReadonlyArray<{ id: TabId; label: string; badge?: string }> = [
  { id: "agent", label: "Agent & HITL", badge: "AI" },
  { id: "basket", label: "Basket Split" },
  { id: "ingest", label: "Ingest" },
  { id: "evidence", label: "Evidence & History" },
];

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

interface AppProps {
  client?: MarketOpsClient;
}

export function App({ client }: AppProps) {
  const [mode, setMode] = useState<AppMode>("consumer");
  const [activeTab, setActiveTab] = useState<TabId>("agent");
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const apiClient = useMemo(
    () => client ?? createMarketOpsClient(),
    [client]
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Storage unavailable or blocked; keep in-memory theme state.
    }
  }, [theme]);

  const isDark = theme === "dark";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-4 px-2 py-3.5 sm:px-3">
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-700 text-sm font-bold text-white shadow-xs"
            >
              MO
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Market Ops Agent
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Household Grocery &amp; Pharmacy Price Intelligence
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Application mode"
              className="flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
            >
              {(["consumer", "admin"] as const).map((appMode) => {
                const isActive = appMode === mode;
                return (
                  <button
                    key={appMode}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setMode(appMode)}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize transition ${
                      isActive
                        ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    {appMode === "consumer" ? "Consumer" : "Admin"}
                  </button>
                );
              })}
            </div>

            {mode === "admin" ? (
              <nav aria-label="Primary" className="flex flex-wrap gap-2">
                {TABS.map((tab) => {
                  const isActive = tab.id === activeTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                        isActive
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.badge ? (
                        <span
                          aria-hidden="true"
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            isActive
                              ? "bg-emerald-500/40 text-white"
                              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          }`}
                        >
                          {tab.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </nav>
            ) : null}

            <button
              type="button"
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              title={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700 transition hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700"
            >
              {isDark ? (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                >
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[90rem] px-2 py-6 sm:px-3">
        <div hidden={mode !== "consumer"}>
          <ConsumerAgentView client={apiClient} />
        </div>
        <div hidden={mode !== "admin"}>
          {activeTab === "agent" ? <AgentHitlView client={apiClient} /> : null}
          {activeTab === "basket" ? <BasketSplitView client={apiClient} /> : null}
          {activeTab === "ingest" ? <IngestView client={apiClient} /> : null}
          {activeTab === "evidence" ? (
            <EvidenceHistoryView client={apiClient} />
          ) : null}
        </div>
      </main>
    </div>
  );
}
