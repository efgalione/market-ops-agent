#!/usr/bin/env node
/**
 * Manual smoke check for the Phase 6 React + Tailwind CSS Web UI.
 * Verifies local FastAPI bridge + Agent HTTP server readiness (or prints startup hints).
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";

const useColor = !process.env.NO_COLOR && process.stdout.isTTY;
const paint = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const green = (t) => paint("32", t);
const yellow = (t) => paint("33", t);
const cyan = (t) => paint("36", t);
const bold = (t) => paint("1", t);

async function probeHealth(name, url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    const traceId = res.headers.get("x-trace-id") ?? "none";
    const body = await res.json();
    console.log(
      `${green("[PASS]")} ${bold(name)} (${url}) -> HTTP ${res.status} trace=${traceId} body=${JSON.stringify(body)}`
    );
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(
      `${yellow("[SKIP]")} ${bold(name)} (${url}) not reachable: ${msg}`
    );
    return false;
  }
}

async function main() {
  console.log(bold(cyan("Market Ops Web UI — Phase 6 Smoke Check")));

  const distDir = resolve(process.cwd(), "dist", "index.html");
  if (existsSync(distDir)) {
    console.log(`${green("[PASS]")} Production bundle present at ${distDir}`);
  } else {
    console.log(
      `${yellow("[WARN]")} Production bundle not found. Run: npm run build`
    );
  }

  const ingestionUrl =
    process.env.VITE_INGESTION_PROXY_TARGET ?? "http://127.0.0.1:8000";
  const agentUrl =
    process.env.VITE_AGENT_PROXY_TARGET ?? "http://127.0.0.1:3001";

  const ingestionUp = await probeHealth(
    "FastAPI Bridge",
    `${ingestionUrl}/health`
  );
  const agentUp = await probeHealth("Agent HTTP Server", `${agentUrl}/health`);

  if (!ingestionUp || !agentUp) {
    console.log(
      `\n${cyan("Tip:")} Start all three local processes to test the full browser UI:`
    );
    console.log(
      "  1. cd services/ingestion && uv run uvicorn market_ops_ingestion.api.app:app --reload"
    );
    console.log("  2. cd services/agent && npm run dev:serve");
    console.log("  3. cd services/web && npm run dev");
  }
}

await main();
