/**
 * Manual end-to-end smoke test for the Phase 3B TypeScript Strands Agent CLI.
 *
 * Prerequisites:
 *   1. Start PostgreSQL + FastAPI bridge:
 *      cd services/ingestion && uv run uvicorn market_ops_ingestion.api.app:app --reload
 *   2. Export GEMINI_API_KEY (and optional AGENT_API_BASE_URL=http://127.0.0.1:8000)
 *   3. Run:
 *      cd services/agent && npx tsx examples/agent_cli_smoke.ts
 */
import { createMarketOpsAgent } from "../src/agent.js";
import type { AuditEvent } from "../src/hooks/auditHook.js";
import { ansi } from "../src/ui/ansi.js";

function formatAuditLine(event: AuditEvent): string {
  const statusColor =
    event.status === "ok" || event.status === "approved"
      ? ansi.green(event.status)
      : ansi.red(event.status);
  const truncatedNote = event.truncated ? ansi.yellow(" truncated=true") : "";
  const errorNote = event.error_code
    ? ansi.red(` error=${event.error_code}`)
    : "";
  return (
    `${ansi.dim("[audit]")} ${ansi.yellow(event.tool_name)} ` +
    `status=${statusColor}${truncatedNote}${errorNote} ` +
    `${ansi.dim(`(${event.duration_ms}ms)`)}`
  );
}

async function main(): Promise<void> {
  if (!process.env.GEMINI_API_KEY) {
    process.stderr.write(
      `${ansi.red("GEMINI_API_KEY is not set.")} Export GEMINI_API_KEY before running this smoke test.\n`
    );
    process.exitCode = 1;
    return;
  }

  const { agent, config } = createMarketOpsAgent({
    printer: false,
    auditSink: (event) => {
      process.stderr.write(`${formatAuditLine(event)}\n`);
    },
  });

  const prompt =
    process.argv.slice(2).join(" ").trim() ||
    "Compare recent yerba mate unit prices across merchants and check if there was a recent price spike.";

  process.stdout.write(
    `${ansi.bold(ansi.cyan("=== Market Ops Phase 3B Agent CLI Smoke Test ==="))}\n` +
      `${ansi.bold("Query:")} ${prompt}\n` +
      `${ansi.dim(`Bridge: ${config.apiBaseUrl} | Model: ${config.geminiModel}`)}\n\n`
  );
  const result = await agent.invoke(prompt);
  const text = result.toString().trim();
  process.stdout.write(
    `\n${ansi.bold(ansi.green("=== Agent Response ==="))}\n${text || ansi.yellow("(empty response)")}\n`
  );
}

main().catch((err) => {
  process.stderr.write(
    `${ansi.red("Smoke test failed:")} ${err instanceof Error ? err.message : String(err)}\n`
  );
  process.exitCode = 1;
});
