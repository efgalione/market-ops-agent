import { randomUUID } from "node:crypto";
import type { HitlApprovalRequest, HitlPrompter } from "./hitlGate.js";
import type { AuditEvent } from "./auditHook.js";

export interface PendingHitlDescriptor {
  readonly requestId: string;
  readonly action: string;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
  readonly traceId: string;
}

export type AgentRunOutcome =
  | {
      readonly status: "completed";
      readonly answer: string;
      readonly traceId: string;
      readonly auditEvents: readonly AuditEvent[];
    }
  | ({
      readonly status: "awaiting_hitl";
    } & PendingHitlDescriptor);

interface PendingEntry {
  readonly resolveHitl: (approved: boolean) => void;
  readonly runPromise: Promise<AgentRunOutcome>;
  readonly traceId: string;
}

export class HttpHitlManager {
  private readonly pending = new Map<string, PendingEntry>();
  private activeNotify: ((descriptor: PendingHitlDescriptor) => void) | null = null;
  private activeTraceId = "";
  private activeRunPromise: Promise<AgentRunOutcome> | null = null;

  createPrompter(): HitlPrompter {
    return (request: HitlApprovalRequest) => {
      const requestId = randomUUID();
      const traceId = this.activeTraceId || randomUUID();
      return new Promise<boolean>((resolve) => {
        const runPromise =
          this.activeRunPromise ??
          Promise.resolve({
            status: "completed",
            answer: "",
            traceId,
            auditEvents: [],
          } as const);

        this.pending.set(requestId, {
          resolveHitl: resolve,
          runPromise,
          traceId,
        });

        const notify = this.activeNotify;
        this.activeNotify = null;
        if (notify) {
          notify({
            requestId,
            action: request.actionName,
            summary: request.summary,
            payload: request.details,
            traceId,
          });
        }
      });
    };
  }

  async runWithPause(
    traceId: string,
    execute: () => Promise<{ answer: string; auditEvents: readonly AuditEvent[] }>
  ): Promise<AgentRunOutcome> {
    this.activeTraceId = traceId;

    const hitlPausePromise = new Promise<AgentRunOutcome>((resolvePause) => {
      this.activeNotify = (descriptor) => {
        resolvePause({
          status: "awaiting_hitl",
          ...descriptor,
        });
      };
    });

    let resolveRun!: (outcome: AgentRunOutcome) => void;
    let rejectRun!: (err: unknown) => void;
    const runPromise = new Promise<AgentRunOutcome>((res, rej) => {
      resolveRun = res;
      rejectRun = rej;
    });
    this.activeRunPromise = runPromise;

    execute()
      .then((res) =>
        resolveRun({
          status: "completed",
          answer: res.answer,
          traceId,
          auditEvents: res.auditEvents,
        })
      )
      .catch(rejectRun);

    return Promise.race([runPromise, hitlPausePromise]);
  }

  async resolve(requestId: string, approved: boolean): Promise<AgentRunOutcome | null> {
    const entry = this.pending.get(requestId);
    if (!entry) {
      return null;
    }
    this.pending.delete(requestId);
    this.activeTraceId = entry.traceId;
    this.activeRunPromise = entry.runPromise;

    const nextPausePromise = new Promise<AgentRunOutcome>((resolvePause) => {
      this.activeNotify = (descriptor) => {
        resolvePause({
          status: "awaiting_hitl",
          ...descriptor,
        });
      };
    });

    entry.resolveHitl(approved);
    return Promise.race([entry.runPromise, nextPausePromise]);
  }
}
