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

async function main(): Promise<void> {
  if (!process.env.GEMINI_API_KEY) {
    process.stderr.write(
      "GEMINI_API_KEY is not set. Export GEMINI_API_KEY before running this smoke test.\n"
    );
    process.exitCode = 1;
    return;
  }

  const { agent, config } = createMarketOpsAgent({
    printer: false,
    auditSink: (event) => {
      process.stderr.write(`[audit] ${JSON.stringify(event)}\n`);
    },
  });

  const prompt =
    process.argv.slice(2).join(" ").trim() ||
    "Compare recent yerba mate unit prices across merchants and check if there was a recent price spike.";

  process.stdout.write(
    `Running smoke query against ${config.apiBaseUrl} (model=${config.geminiModel})...\n\n`
  );
  const result = await agent.invoke(prompt);
  process.stdout.write(`\nAgent response:\n${result.toString()}\n`);
}

main().catch((err) => {
  process.stderr.write(
    `Smoke test failed: ${err instanceof Error ? err.message : String(err)}\n`
  );
  process.exitCode = 1;
});
