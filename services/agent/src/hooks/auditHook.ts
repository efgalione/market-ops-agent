/**
 * Structured JSON audit logging hook for tool calls and HITL decisions.
 */

export interface AuditEvent {
  readonly timestamp: string;
  readonly event_type: "tool_call" | "hitl_decision";
  readonly tool_name: string;
  readonly status: "ok" | "error" | "approved" | "rejected";
  readonly duration_ms: number;
  readonly trace_id?: string;
  readonly truncated?: boolean;
  readonly error_code?: string;
  readonly metadata?: Record<string, unknown>;
}

export type AuditSink = (event: AuditEvent) => void;

export function createStderrAuditSink(): AuditSink {
  return (event) => {
    process.stderr.write(`${JSON.stringify(event)}\n`);
  };
}

export class AuditLogger {
  private readonly sink: AuditSink;

  constructor(sink: AuditSink = createStderrAuditSink()) {
    this.sink = sink;
  }

  record(event: AuditEvent): void {
    this.sink(event);
  }
}
