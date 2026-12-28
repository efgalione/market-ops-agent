import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMarketOpsClient } from "../src/api/client.ts";
import type { AgentAskResponse, AuditEvent } from "../src/api/types.ts";
import { ConsumerAgentView } from "../src/components/ConsumerAgentView.tsx";

type AgentResponseResult = Awaited<
  ReturnType<ReturnType<typeof createMarketOpsClient>["askAgent"]>
>;

function createClient() {
  return createMarketOpsClient({
    ingestionBaseUrl: "/api/ingestion",
    agentBaseUrl: "/api/agent",
  });
}

function completedResponse(
  answer: string,
  auditEvents: AuditEvent[] = []
): AgentResponseResult {
  return {
    traceId: "trace-consumer",
    data: {
      status: "completed",
      answer,
      traceId: "trace-consumer",
      auditEvents,
    },
  };
}

function awaitingHitlResponse(
  payload: Record<string, unknown> = {}
): AgentResponseResult {
  return {
    traceId: "trace-consumer",
    data: {
      status: "awaiting_hitl",
      requestId: "11111111-1111-4111-8111-111111111111",
      action: "confirm_basket_plan",
      summary: "Confirm this shopping plan.",
      payload,
      traceId: "trace-consumer",
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function askQuestion(question = "When should I buy milk?") {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Message" }), question);
  await user.click(screen.getByRole("button", { name: "Send message" }));
  return user;
}

describe("ConsumerAgentView", () => {
  it("shows only an in-progress status while the request is pending", async () => {
    const client = createClient();
    const request = deferred<AgentResponseResult>();
    const askAgent = vi
      .spyOn(client, "askAgent")
      .mockReturnValue(request.promise);
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(askAgent).toHaveBeenCalledWith("When should I buy milk?");
    expect(
      screen.getByRole("heading", { name: "Checking your question" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Message" })
    ).toBeDisabled();
    expect(screen.queryByText(/Searching prices/)).not.toBeInTheDocument();

    await act(async () => {
      request.resolve(completedResponse("Milk is usually due soon."));
      await request.promise;
    });

    expect(
      await screen.findByText("Milk is usually due soon.")
    ).toBeInTheDocument();
  });

  it("shows a recoverable error and retries the same question", async () => {
    const client = createClient();
    const askAgent = vi
      .spyOn(client, "askAgent")
      .mockRejectedValueOnce(new Error("service unavailable"))
      .mockResolvedValueOnce(completedResponse("Prices are available."));
    render(<ConsumerAgentView client={client} />);

    const user = await askQuestion();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "I could not answer that just now."
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Prices are available.")).toBeInTheDocument();
    expect(askAgent).toHaveBeenCalledTimes(2);
    expect(askAgent).toHaveBeenLastCalledWith("When should I buy milk?");
  });

  it("summarizes only allowlisted audit events without raw audit data", async () => {
    const client = createClient();
    const unsafeEvent = {
      timestamp: "2026-12-27T12:00:00Z",
      event_type: "tool_call",
      tool_name: "search_price_evidence",
      status: "ok",
      duration_ms: 12,
      payload: "raw tool payload",
      retrieved_text: "private retrieved text",
    } satisfies AuditEvent & {
      payload: string;
      retrieved_text: string;
    };
    const unknownEvent = {
      ...unsafeEvent,
      tool_name: "unknown_tool",
    };
    vi.spyOn(client, "askAgent").mockResolvedValue(
      completedResponse("The latest price is available.", [
        unsafeEvent,
        unknownEvent,
        { ...unsafeEvent, status: "error" },
      ])
    );
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(
      await screen.findByRole("region", { name: "Qué revisé" })
    ).toBeInTheDocument();
    expect(screen.getByText("Consulté precios disponibles")).toBeInTheDocument();
    expect(screen.queryByText("unknown_tool")).not.toBeInTheDocument();
    expect(screen.queryByText("raw tool payload")).not.toBeInTheDocument();
    expect(screen.queryByText("private retrieved text")).not.toBeInTheDocument();
  });

  it("groups repeated audit events into concise Spanish activity summaries", async () => {
    const client = createClient();
    const baseEvent: AuditEvent = {
      timestamp: "2026-12-27T12:00:00Z",
      event_type: "tool_call",
      tool_name: "search_price_evidence",
      status: "ok",
      duration_ms: 10,
    };
    vi.spyOn(client, "askAgent").mockResolvedValue(
      completedResponse("Comparación lista.", [
        baseEvent,
        baseEvent,
        baseEvent,
        { ...baseEvent, tool_name: "get_price_history" },
        baseEvent,
        baseEvent,
        { ...baseEvent, tool_name: "get_price_history" },
        { ...baseEvent, tool_name: "confirm_basket_plan", status: "approved" },
      ])
    );
    render(<ConsumerAgentView client={client} />);

    await askQuestion("Compara precios de yerba");

    const activityRegion = await screen.findByRole("region", {
      name: "Qué revisé",
    });
    expect(activityRegion).toHaveTextContent(
      "Consulté precios disponibles (5 búsquedas)"
    );
    expect(activityRegion).toHaveTextContent(
      "Revisé cambios recientes de precios (2 consultas)"
    );
    expect(activityRegion).toHaveTextContent("Cambio solicitado aprobado");
  });

  it("renders markdown responses safely without exposing raw asterisks or executing HTML", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(
      completedResponse(
        [
          "## Comparativa de yerba",
          "",
          "**Baldo:** 196 UYU/kg (Fuente: Disco, 2026-12-27)",
          "",
          "- **Canarias:** 210 UYU/kg",
          "- **Armiño:** 185 UYU/kg",
          "",
          "| Producto | Comercio | Precio | Fecha |",
          "| --- | --- | ---: | --- |",
          "| Baldo 1kg | Disco | 196 UYU/kg | 2026-12-27 |",
          "",
          '<script>alert("xss")</script>',
        ].join("\n")
      )
    );
    const { container } = render(<ConsumerAgentView client={client} />);

    await askQuestion("Precio de yerba Baldo");

    expect(
      await screen.findByRole("heading", { name: "Comparativa de yerba" })
    ).toBeInTheDocument();
    const boldLabel = screen.getByText("Baldo:");
    expect(boldLabel.tagName).toBe("STRONG");
    expect(screen.queryByText(/\*\*Baldo:\*\*/)).not.toBeInTheDocument();
    expect(screen.getByText(/196 UYU\/kg.*2026-12-27/)).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(
      screen.getByText('<script>alert("xss")</script>')
    ).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
  });

  it("omits activity when there are no returned audit events", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(
      completedResponse("There are no recent price updates.")
    );
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(
      await screen.findByText("There are no recent price updates.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Qué revisé" })
    ).not.toBeInTheDocument();
  });

  it("keeps a HITL action pending until the user explicitly approves it", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(
      awaitingHitlResponse({
        estimated_total: "001.2300",
        currency: "UYU",
      })
    );
    const resolution = deferred<AgentResponseResult>();
    const resolveHitl = vi
      .spyOn(client, "resolveHitl")
      .mockReturnValue(resolution.promise);
    render(<ConsumerAgentView client={client} />);
    const user = await askQuestion();

    expect(
      await screen.findByRole("heading", {
        name: "Confirm this shopping plan?",
      })
    ).toBeInTheDocument();
    expect(screen.getByText("001.2300")).toBeInTheDocument();
    expect(screen.getByText("UYU")).toBeInTheDocument();
    expect(resolveHitl).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^Approve/ }));

    expect(resolveHitl).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      true
    );
    expect(
      screen.getByRole("button", { name: /^Approve/ })
    ).toBeDisabled();
    expect(
      screen.getByRole("heading", { name: "Processing your choice" })
    ).toBeInTheDocument();

    await act(async () => {
      resolution.resolve(completedResponse("The shopping plan was approved."));
      await resolution.promise;
    });

    expect(
      await screen.findByText("The shopping plan was approved.")
    ).toBeInTheDocument();
  });

  it("sends an explicit rejection through the existing HITL client", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(awaitingHitlResponse());
    const resolveHitl = vi
      .spyOn(client, "resolveHitl")
      .mockResolvedValue(completedResponse("The change was declined."));
    render(<ConsumerAgentView client={client} />);
    const user = await askQuestion();

    await user.click(screen.getByRole("button", { name: /^Do not approve/ }));

    expect(resolveHitl).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      false
    );
    expect(
      await screen.findByText("The change was declined.")
    ).toBeInTheDocument();
  });

  it("omits shopping cost unless both backend amount and currency are present", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(
      awaitingHitlResponse({ currency: "UYU" })
    );
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(
      await screen.findByRole("heading", {
        name: "Confirm this shopping plan?",
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: /Estimated shopping total/ })
    ).not.toBeInTheDocument();
  });

  it("preserves the backend total_cost string when it is supplied", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(
      awaitingHitlResponse({ total_cost: "0007.5000", currency: "UYU" })
    );
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(await screen.findByText("0007.5000")).toBeInTheDocument();
    expect(screen.getByText("UYU")).toBeInTheDocument();
  });

  it("omits shopping cost when the backend currency is absent", async () => {
    const client = createClient();
    vi.spyOn(client, "askAgent").mockResolvedValue(
      awaitingHitlResponse({ estimated_total: "12.50" })
    );
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(
      await screen.findByRole("heading", {
        name: "Confirm this shopping plan?",
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: /Estimated shopping total/ })
    ).not.toBeInTheDocument();
  });

  it("does not fabricate activity or cost for an unsupported action", async () => {
    const client = createClient();
    const unsupportedAction: AgentAskResponse = {
      status: "awaiting_hitl",
      requestId: "11111111-1111-4111-8111-111111111111",
      action: "unknown_action",
      summary: "Review the requested change.",
      payload: { estimated_total: "10.00", currency: "UYU" },
      traceId: "trace-consumer",
    };
    vi.spyOn(client, "askAgent").mockResolvedValue({
      traceId: "trace-consumer",
      data: unsupportedAction,
    });
    render(<ConsumerAgentView client={client} />);

    await askQuestion();

    expect(
      await screen.findByRole("heading", {
        name: "Approve this requested change?",
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: /Estimated shopping total/ })
    ).not.toBeInTheDocument();
  });
});
