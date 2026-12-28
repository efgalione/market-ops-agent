import { useEffect, useMemo, useState } from "react";
import { createMarketOpsClient, type MarketOpsClient } from "./api/client.ts";
import { AgentHitlView } from "./components/AgentHitlView.tsx";
import { BasketSplitView } from "./components/BasketSplitView.tsx";
import { ConsumerAgentView } from "./components/ConsumerAgentView.tsx";
import { EvidenceHistoryView } from "./components/EvidenceHistoryView.tsx";
import { IngestView } from "./components/IngestView.tsx";
import {
  GATE_STORAGE_KEYS,
  readStorage,
} from "./components/LinkedInGateModal.tsx";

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
  initialAdminUnlocked?: boolean;
}

export function App({ client, initialAdminUnlocked = false }: AppProps) {
  const [mode, setMode] = useState<AppMode>("consumer");
  const [activeTab, setActiveTab] = useState<TabId>("agent");
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [adminUnlocked, setAdminUnlocked] = useState(
    () =>
      initialAdminUnlocked ||
      readStorage(GATE_STORAGE_KEYS.admin) === "true" ||
      readStorage(GATE_STORAGE_KEYS.verified) === "true"
  );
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
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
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
            {adminUnlocked ? (
              <div
                role="group"
                aria-label="Application mode"
                data-admin-unlocked="true"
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
            ) : null}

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

            <a
              href="https://www.linkedin.com/in/efgalione/"
              target="_blank"
              rel="noreferrer"
              aria-label="LinkedIn profile"
              title="LinkedIn profile"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-sky-700 dark:hover:bg-sky-950 dark:hover:text-sky-300"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-4 w-4"
              >
                <path d="M6.5 8.25H3.25V19H6.5V8.25ZM4.88 3A1.88 1.88 0 1 0 4.88 6.76A1.88 1.88 0 0 0 4.88 3ZM19.75 12.82C19.75 9.73 17.99 8 15.26 8C13.53 8 12.76 8.87 12.31 9.48V8.25H9.06V19H12.31V13.69C12.31 12.5 12.54 11.35 14.04 11.35C15.52 11.35 15.54 12.71 15.54 13.76V19H18.79V13.07C18.79 12.98 18.79 12.89 18.79 12.82H19.75Z" />
              </svg>
            </a>

            <a
              href="https://github.com/efgalione/market-ops-agent/"
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub profile"
              title="GitHub repository"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700 transition hover:border-slate-400 hover:bg-slate-200 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-4 w-4"
              >
                <path d="M12 2C6.48 2 2 6.58 2 12.23C2 16.75 4.87 20.55 8.84 21.97C9.34 22.06 9.52 21.74 9.52 21.47C9.52 21.22 9.51 20.36 9.51 19.49C6.73 20.09 6.14 18.19 6.14 18.19C5.69 17.02 5.03 16.7 5.03 16.7C4.12 16.08 5.1 16.09 5.1 16.09C6.1 16.16 6.64 17.17 6.64 17.17C7.54 18.72 8.97 18.28 9.54 18.01C9.63 17.34 9.89 16.89 10.18 16.62C7.8 16.35 5.3 15.45 5.3 11.48C5.3 10.37 5.68 9.46 6.35 8.74C6.25 8.47 5.91 7.44 6.45 6.05C6.45 6.05 7.32 5.77 9.51 7.16C10.31 6.92 11.16 6.8 12 6.8C12.84 6.8 13.69 6.92 14.49 7.16C16.68 5.77 17.55 6.05 17.55 6.05C18.09 7.44 17.75 8.47 17.65 8.74C18.32 9.46 18.7 10.37 18.7 11.48C18.7 15.46 16.19 16.34 13.81 16.61C14.17 16.93 14.49 17.55 14.49 18.49C14.49 19.82 14.48 21.13 14.48 21.47C14.48 21.74 14.66 22.07 15.17 21.97C19.13 20.55 22 16.75 22 12.23C22 6.58 17.52 2 12 2Z" />
              </svg>
            </a>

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

      <main className="mx-auto w-full max-w-[90rem] flex-1 px-2 py-6 sm:px-3">
        <div hidden={mode !== "consumer"}>
          <ConsumerAgentView
            client={apiClient}
            onAdminUnlock={() => setAdminUnlocked(true)}
          />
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

      <footer className="border-t border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 py-4 text-sm text-slate-500 dark:text-slate-400">
          <span>Created by</span>
          <a
            href="https://www.linkedin.com/in/efgalione/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-slate-700 underline-offset-4 hover:text-emerald-700 hover:underline dark:text-slate-200 dark:hover:text-emerald-400"
          >
            Esteban Fernandez Galione
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="https://github.com/efgalione/market-ops-agent/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-slate-700 underline-offset-4 hover:text-emerald-700 hover:underline dark:text-slate-200 dark:hover:text-emerald-400"
          >
            GitHub repository
          </a>
        </div>
      </footer>
    </div>
  );
}
