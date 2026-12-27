#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createMarketOpsAgent } from "./agent.js";

function parsePromptFlag(argv: readonly string[]): string | undefined {
  const index = argv.indexOf("--prompt");
  if (index === -1) {
    return undefined;
  }
  const value = argv[index + 1];
  return value && value.trim() ? value.trim() : undefined;
}

async function runCli(): Promise<void> {
  const singlePrompt = parsePromptFlag(process.argv.slice(2));
  const { agent, config } = createMarketOpsAgent({ printer: false });

  if (singlePrompt) {
    const result = await agent.invoke(singlePrompt);
    stdout.write(`${result.toString()}\n`);
    return;
  }

  stdout.write(
    `Market Ops Agent CLI (model=${config.geminiModel}, bridge=${config.apiBaseUrl})\n`
  );
  stdout.write("Type your question, or 'exit' / 'quit' to stop.\n\n");

  const rl = createInterface({ input: stdin, output: stdout });
  try {
    while (true) {
      const line = await rl.question("you> ");
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      if (trimmed === "exit" || trimmed === "quit") {
        break;
      }
      const result = await agent.invoke(trimmed);
      stdout.write(`\nagent> ${result.toString()}\n\n`);
    }
  } finally {
    rl.close();
  }
}

runCli().catch((err) => {
  process.stderr.write(
    `Fatal CLI error: ${err instanceof Error ? err.message : String(err)}\n`
  );
  process.exitCode = 1;
});
