import { createInterface } from "node:readline/promises";
import { stdin as defaultInput, stdout as defaultOutput } from "node:process";
import { ansi } from "../ui/ansi.js";

/**
 * Human-in-the-Loop (HITL) confirmation gate for state-mutating or plan-commitment actions.
 */

export interface HitlApprovalRequest {
  readonly actionName: string;
  readonly summary: string;
  readonly details: Record<string, unknown>;
}

export type HitlPrompter = (request: HitlApprovalRequest) => Promise<boolean>;

export function createCliHitlPrompter(): HitlPrompter {
  return async (request) => {
    if (!process.stdin.isTTY) {
      return false;
    }

    const rl = createInterface({
      input: defaultInput,
      output: defaultOutput,
    });

    try {
      defaultOutput.write(
        `\n${ansi.bold(ansi.yellow("[HITL CONFIRMATION REQUIRED]"))} ${ansi.bold("Action:")} ${request.actionName}\n` +
          `${ansi.bold("Summary:")} ${request.summary}\n` +
          `${ansi.dim(`Details: ${JSON.stringify(request.details)}`)}\n`
      );
      const answer = await rl.question(
        `${ansi.cyan("Approve this action? (y/N):")} `
      );
      const normalized = answer.trim().toLowerCase();
      return normalized === "y" || normalized === "yes";
    } finally {
      rl.close();
    }
  };
}
