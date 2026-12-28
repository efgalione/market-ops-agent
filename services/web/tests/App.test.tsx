import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { MarketOpsClient } from "../src/api/client.ts";
import { ApiClientError } from "../src/api/types.ts";
import { GATE_STORAGE_KEYS } from "../src/components/LinkedInGateModal.tsx";

function createMockClient(
  overrides: Partial<MarketOpsClient> = {}
): MarketOpsClient {
  return {
    ingestText: vi.fn().mockResolvedValue({
      traceId: "trace-ing-1",
      data: {
        inserted_count: 1,
        skipped_duplicate_count: 1,
        unresolved_count: 0,
        merchant: "Tienda Inglesa",
        source_type: "receipt",
        observations: [
          {
            observation_id: "obs-1",
            canonical_item_id: "item-1",
            canonical_name: "Yerba Mate 1kg",
            category_slug: "alimento",
            merchant: "Tienda Inglesa",
            channel: "in_store",
            observed_at: "2026-12-27T12:00:00Z",
            currency: "UYU",
            total_price: "245.00",
            quantity: "1",
            unit: "kg",
            source_type: "receipt",
            normalized_price: {
              unit_price: "245.0000",
              canonical_unit: "kg",
              canonical_quantity: "1",
              currency: "UYU",
            },
          },
        ],
        unresolved_items: [],
      },
    }),
    searchEvidence: vi.fn().mockResolvedValue({
      traceId: "trace-search-1",
      data: {
        query: "yerba",
        total_candidates: 1,
        items: [
          {
            document_id: "doc-1",
            content: '<script>alert("xss")</script> Yerba Canarias 1kg $245',
            canonical_name: "Yerba Mate 1kg",
            category_slug: "alimento",
            merchant: "Tienda Inglesa",
            currency: "UYU",
            unit_price: "245.0000",
            canonical_unit: "kg",
            observed_at: "2026-12-27T12:00:00Z",
            rrf_score: 0.91,
          },
        ],
      },
    }),
    getPriceHistory: vi.fn().mockResolvedValue({
      traceId: "trace-hist-1",
      data: {
        canonical_name: "Yerba Mate 1kg",
        canonical_unit: "kg",
        currency: "UYU",
        observation_count: 2,
        min_unit_price: "230.0000",
        max_unit_price: "245.0000",
        avg_unit_price: "237.5000",
        latest_unit_price: "245.0000",
        points: [
          {
            observed_at: "2026-12-20T12:00:00Z",
            merchant: "Disco",
            unit_price: "230.0000",
            canonical_unit: "kg",
            currency: "UYU",
            source_type: "receipt",
          },
        ],
      },
    }),
    getPriceSpike: vi.fn().mockResolvedValue({
      traceId: "trace-spike-1",
      data: {
        canonical_name: "Yerba Mate 1kg",
        status: "spike",
        is_spike: true,
        latest_unit_price: "245.0000",
        rolling_baseline_price: "200.0000",
        delta_pct: "22.50",
        currency: "UYU",
      },
    }),
    getCadence: vi.fn().mockResolvedValue({
      traceId: "trace-cadence-1",
      data: {
        canonical_name: "Yerba Mate 1kg",
        cadence_label: "biweekly",
        median_interval_days: "14.0",
        days_since_last_purchase: 12,
        next_expected_date: "2026-12-29",
        replenishment_status: "due_soon",
      },
    }),
    computeBasketSplit: vi.fn().mockResolvedValue({
      traceId: "trace-basket-1",
      data: {
        currency: "UYU",
        total_cost: "361.00",
        single_merchant_baseline: {
          merchant: "Tienda Inglesa",
          total_cost: "400.00",
        },
        estimated_savings: "39.00",
        merchants_used: ["Disco"],
        allocations: [
          {
            canonical_item_id: "22222222-2222-4222-8222-222222222222",
            canonical_name: "Whole Milk UHT",
            merchant: "Disco",
            requested_quantity: "2",
            requested_unit: "l",
            unit_price: "58.0000",
            estimated_cost: "116.00",
            observed_at: "2026-12-27T10:00:00Z",
          },
          {
            canonical_item_id: "33333333-3333-4333-8333-333333333333",
            canonical_name: "Yerba Mate 1kg",
            merchant: "Disco",
            requested_quantity: "1",
            requested_unit: "kg",
            unit_price: "245.0000",
            estimated_cost: "100.00",
            observed_at: "2026-12-27T10:00:00Z",
          },
        ],
        uncovered_items: [
          {
            canonical_item_id: null,
            canonical_name: "Olive Oil 500ml",
            requested_quantity: "1",
            requested_unit: "unit",
            reason: "no_observations",
          },
        ],
      },
    }),
    askAgent: vi.fn().mockResolvedValue({
      traceId: "trace-agent-1",
      data: {
        status: "awaiting_hitl",
        requestId: "11111111-1111-4111-8111-111111111111",
        action: "confirm_basket_plan",
        summary: "Confirm 2-merchant split for 361.00 UYU",
        payload: { total_cost: "361.00", currency: "UYU" },
        traceId: "trace-agent-1",
      },
    }),
    resolveHitl: vi.fn().mockResolvedValue({
      traceId: "trace-agent-1",
      data: {
        status: "completed",
        answer: "Basket plan confirmed!",
        traceId: "trace-agent-1",
        auditEvents: [
          {
            timestamp: "2026-12-27T12:00:00Z",
            event_type: "tool_call",
            tool_name: "confirm_basket_plan",
            status: "ok",
            duration_ms: 12,
          },
        ],
      },
    }),
    ...overrides,
  };
}

function renderAdminApp(client: MarketOpsClient) {
  render(<App client={client} initialAdminUnlocked />);
  fireEvent.click(screen.getByRole("button", { name: "Admin" }));
}

describe("Market Ops React UI", () => {
  it("hides the Admin button by default until unlocked", () => {
    window.localStorage.clear();
    render(<App client={createMockClient()} />);
    expect(
      screen.queryByRole("button", { name: "Admin" })
    ).not.toBeInTheDocument();
  });

  it("defaults to Consumer mode and exposes every technical Admin view", () => {
    window.localStorage.setItem(GATE_STORAGE_KEYS.admin, "true");
    const client = createMockClient();
    render(<App client={client} />);

    const linkedIn = screen.getByRole("link", {
      name: "Esteban Fernandez Galione",
    });
    expect(linkedIn).toHaveAttribute(
      "href",
      "https://www.linkedin.com/in/efgalione/"
    );
    expect(
      screen.getByRole("link", { name: "GitHub repository" })
    ).toHaveAttribute(
      "href",
      "https://github.com/efgalione/market-ops-agent/"
    );
    expect(
      screen.getByRole("link", { name: "LinkedIn profile" })
    ).toHaveAttribute(
      "href",
      "https://www.linkedin.com/in/efgalione/"
    );
    expect(
      screen.getByRole("link", { name: "GitHub profile" })
    ).toHaveAttribute(
      "href",
      "https://github.com/efgalione/market-ops-agent/"
    );

    expect(
      screen.getByRole("button", { name: "Consumer" })
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.queryByRole("navigation", { name: "Primary" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ask about your household shopping" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Admin" }));
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const buttons = Array.from(nav.querySelectorAll("button")).map(
      (btn) => btn.textContent?.replace(/AI$/, "").trim() ?? ""
    );
    expect(buttons).toEqual([
      "Agent & HITL",
      "Basket Split",
      "Ingest",
      "Evidence & History",
    ]);
    for (const label of buttons) {
      const button = screen.getByRole("button", { name: label });
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-current", "page");
    }
  });

  it("shares and persists the light or dark theme across modes", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    window.localStorage.setItem(GATE_STORAGE_KEYS.admin, "true");
    document.documentElement.classList.remove("dark");

    const client = createMockClient();
    render(<App client={client} />);

    await user.click(screen.getByRole("button", { name: "Admin" }));
    const toDarkBtn = screen.getByRole("button", {
      name: "Switch to dark mode",
    });
    await user.click(toDarkBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("market-ops-theme")).toBe("dark");

    await user.click(screen.getByRole("button", { name: "Consumer" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Admin" }));
    expect(
      screen.getByRole("button", { name: "Switch to light mode" })
    ).toBeInTheDocument();

    const toLightBtn = screen.getByRole("button", {
      name: "Switch to light mode",
    });
    await user.click(toLightBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("market-ops-theme")).toBe("light");
  });

  it("preserves a pending Consumer approval while switching modes", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(GATE_STORAGE_KEYS.admin, "true");
    const client = createMockClient();
    render(<App client={client} />);

    await user.type(
      screen.getByRole("textbox", { name: "Message" }),
      "Confirm my shopping plan"
    );
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(
      await screen.findByRole("heading", {
        name: "Confirm this shopping plan?",
      })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Consumer" }));
    expect(
      screen.getByRole("heading", { name: "Confirm this shopping plan?" })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Approve/ }));
    await waitFor(() => {
      expect(client.resolveHitl).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-111111111111",
        true
      );
    });
    expect(
      await screen.findByText("Basket plan confirmed!")
    ).toBeInTheDocument();
  });

  it("auto-scrolls agent conversation feed and handles storage/clipboard errors gracefully", async () => {
    const user = userEvent.setup();
    const getItemSpy = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("SecurityError");
      });
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("SecurityError");
      });
    const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const client = createMockClient({
      askAgent: vi.fn().mockResolvedValue({
        traceId: "trace-scroll-1",
        data: {
          status: "completed",
          answer: "Milk prices checked.",
          traceId: "trace-scroll-1",
          auditEvents: [],
        },
      }),
    });

    renderAdminApp(client);

    // Theme toggle still works even when localStorage throws
    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    const feed = screen.getByLabelText("Agent conversation");
    Object.defineProperty(feed, "scrollHeight", {
      value: 640,
      configurable: true,
    });

    await user.type(screen.getByLabelText("Agent prompt"), "Check milk");
    await user.click(screen.getByRole("button", { name: "Ask Agent" }));

    await waitFor(() => {
      expect(screen.getByText("Milk prices checked.")).toBeInTheDocument();
    });
    expect(feed.scrollTop).toBe(640);

    // Clipboard rejection does not throw unhandled error
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("trace-scroll-1");

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });

  it("supports presets, scope inspector, telemetry rail, and session reset in Agent view", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const client = createMockClient({
      askAgent: vi
        .fn()
        .mockResolvedValueOnce({
          traceId: "trace-ro-1",
          data: {
            status: "completed",
            answer: "Yerba Mate is cheapest at Disco (230 UYU/kg).",
            traceId: "trace-ro-1",
            auditEvents: [
              {
                timestamp: "2026-12-27T12:00:00Z",
                event_type: "tool_call",
                tool_name: "search_price_evidence",
                status: "ok",
                duration_ms: 18,
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          traceId: "trace-ro-2",
          data: {
            status: "completed",
            answer: "Whole Milk UHT cadence is weekly.",
            traceId: "trace-ro-2",
            auditEvents: [],
          },
        }),
    });

    renderAdminApp(client);

    // Toggle scope & guardrails tool list
    await user.click(screen.getByRole("button", { name: "View tools" }));
    expect(screen.getByText("search_price_evidence")).toBeInTheDocument();
    expect(screen.getByText("confirm_basket_plan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Hide tools" }));

    // Use a quick-start preset and submit
    await user.click(
      screen.getByRole("button", { name: /Compare Yerba Mate/ })
    );
    await user.click(screen.getByRole("button", { name: "Ask Agent" }));

    await waitFor(() => {
      expect(
        screen.getByText("Yerba Mate is cheapest at Disco (230 UYU/kg).")
      ).toBeInTheDocument();
    });
    expect(screen.getByText("1 tool • 18ms")).toBeInTheDocument();
    expect(screen.getByText("1 calls")).toBeInTheDocument();

    // Copy Trace ID
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("trace-ro-1");

    // Second turn adds to session history
    await user.click(
      screen.getByRole("button", { name: /Check Milk Cadence/ })
    );
    await user.click(screen.getByRole("button", { name: "Ask Agent" }));
    await waitFor(() => {
      expect(
        screen.getByText("Whole Milk UHT cadence is weekly.")
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Session History (1 earlier)")).toBeInTheDocument();

    // Reset session
    await user.click(screen.getByRole("button", { name: "Reset Session" }));
    expect(
      screen.getByText("Ready to orchestrate your household market ops")
    ).toBeInTheDocument();
  });

  it("validates empty ingest input and renders ingestion summary", async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    renderAdminApp(client);

    await user.click(screen.getByRole("button", { name: "Ingest" }));
    await user.click(screen.getByRole("button", { name: "Ingest Observation" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter receipt or promo text"
    );
    expect(client.ingestText).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Ingest" }));
    await user.selectOptions(screen.getByLabelText("Source Type"), "promo");
    await user.type(screen.getByLabelText("Merchant (optional)"), "Tienda Inglesa");
    await user.type(screen.getByLabelText("Valid From (optional)"), "2026-12-27");
    await user.type(screen.getByLabelText("Valid To (optional)"), "2026-12-31");
    await user.click(
      screen.getByRole("button", { name: "Load Sample Receipt" })
    );
    await user.click(screen.getByRole("button", { name: "Ingest Observation" }));

    await waitFor(() => {
      expect(screen.getByText(/Ingestion Summary/)).toBeInTheDocument();
    });
    expect(screen.getByText("Trace ID: trace-ing-1")).toBeInTheDocument();
    expect(screen.getByText("245.0000 UYU/kg")).toBeInTheDocument();
  });

  it("renders XSS-safe evidence search results and loads history, spike, and cadence", async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    renderAdminApp(client);

    await user.click(
      screen.getByRole("button", { name: "Evidence & History" })
    );
    await user.type(screen.getByLabelText("Search Query"), "yerba");
    await user.type(screen.getByLabelText("Category"), "alimento");
    await user.type(screen.getByLabelText("Merchant"), "Tienda Inglesa");
    await user.clear(screen.getByLabelText("Top K"));
    await user.type(screen.getByLabelText("Top K"), "3");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => {
      expect(screen.getByText(/Retrieved Evidence/)).toBeInTheDocument();
    });
    expect(
      screen.getByText(/<script>alert\("xss"\)<\/script>/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Inspect History" }));
    await waitFor(() => {
      expect(screen.getByText(/PRICE SPIKE \(\+22\.50%\)/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Cadence: biweekly/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Canonical Item Analytics"));
    await user.type(
      screen.getByLabelText("Canonical Item Analytics"),
      "Whole Milk UHT"
    );
    await user.click(
      screen.getByRole("button", { name: "Load History & Spike" })
    );
  });

  it("renders basket split totals verbatim and unavailable item warnings", async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    renderAdminApp(client);

    await user.click(screen.getByRole("button", { name: "Basket Split" }));
    await user.click(screen.getByRole("button", { name: "+ Add Item" }));
    const itemInputs = screen.getAllByPlaceholderText("Canonical item name");
    await user.type(itemInputs[2]!, "Olive Oil 500ml");
    const qtyInputs = screen.getAllByLabelText("Qty");
    await user.clear(qtyInputs[2]!);
    await user.type(qtyInputs[2]!, "1");
    const unitSelects = screen.getAllByLabelText("Unit");
    await user.selectOptions(unitSelects[2]!, "l");
    const removeButtons = screen.getAllByRole("button", { name: "Remove" });
    await user.click(removeButtons[2]!);
    await user.clear(screen.getByLabelText("Max Merchants"));
    await user.type(screen.getByLabelText("Max Merchants"), "3");
    await user.clear(screen.getByLabelText("Currency"));
    await user.type(screen.getByLabelText("Currency"), "uyu");
    await user.click(screen.getByRole("button", { name: "Compute Split" }));

    await waitFor(() => {
      expect(screen.getByText("361.00 UYU")).toBeInTheDocument();
    });
    expect(screen.getByText("39.00 UYU")).toBeInTheDocument();
    expect(screen.getByText(/Olive Oil 500ml/)).toBeInTheDocument();
  });

  it("pauses on HITL confirmation and completes after approval", async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    renderAdminApp(client);

    await user.click(screen.getByRole("button", { name: "Agent & HITL" }));
    await user.type(
      screen.getByLabelText("Agent prompt"),
      "Confirm my basket plan"
    );
    await user.click(screen.getByRole("button", { name: "Ask Agent" }));

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "HITL Confirmation Required" })
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: "Approve & Execute" })
    );
    await waitFor(() => {
      expect(screen.getByText("Basket plan confirmed!")).toBeInTheDocument();
    });
    expect(screen.getByText(/Action approved and executed/)).toBeInTheDocument();

    // Also test HITL rejection flow
    await user.click(screen.getByRole("button", { name: "Ask Agent" }));
    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "HITL Confirmation Required" })
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => {
      expect(
        screen.getByText(/Action rejected and cancelled/)
      ).toBeInTheDocument();
    });
  });

  it("displays recoverable ErrorBanner on HTTP 503", async () => {
    const user = userEvent.setup();
    const client = createMockClient({
      ingestText: vi
        .fn()
        .mockRejectedValue(
          new ApiClientError("ingestion service is not configured", 503, "t-503")
        ),
    });
    renderAdminApp(client);

    await user.click(screen.getByRole("button", { name: "Ingest" }));
    await user.selectOptions(screen.getByLabelText("Source Type"), "promo");
    await user.type(screen.getByLabelText("Merchant (optional)"), "Tienda Inglesa");
    await user.type(screen.getByLabelText("Valid From (optional)"), "2026-12-27");
    await user.type(screen.getByLabelText("Valid To (optional)"), "2026-12-31");
    await user.click(
      screen.getByRole("button", { name: "Load Sample Receipt" })
    );
    await user.click(screen.getByRole("button", { name: "Ingest Observation" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Request failed (HTTP 503)"
      );
    });
    expect(screen.getByText("Trace ID: t-503")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("handles non-spike status and error states in Evidence, Basket, and Agent views", async () => {
    const user = userEvent.setup();
    const err = new ApiClientError("backend timeout", 504, "t-504");
    const client = createMockClient({
      searchEvidence: vi.fn().mockRejectedValue(err),
      getPriceSpike: vi.fn().mockResolvedValue({
        traceId: "t-ok",
        data: {
          canonical_name: "Whole Milk UHT",
          status: "ok",
          is_spike: false,
          latest_unit_price: "58.0000",
          rolling_baseline_price: "58.0000",
          delta_pct: "0.00",
          currency: "UYU",
        },
      }),
      computeBasketSplit: vi.fn().mockRejectedValue(err),
      askAgent: vi.fn().mockRejectedValue(err),
    });

    renderAdminApp(client);

    // Evidence error + non-spike analytics
    await user.click(
      screen.getByRole("button", { name: "Evidence & History" })
    );
    await user.type(screen.getByLabelText("Search Query"), "milk");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("HTTP 504");
    });
    await user.click(
      screen.getByRole("button", { name: "Load History & Spike" })
    );
    await waitFor(() => {
      expect(screen.getByText("Price Status: ok")).toBeInTheDocument();
    });

    // Basket Split error
    await user.click(screen.getByRole("button", { name: "Basket Split" }));
    await user.click(screen.getByRole("button", { name: "Compute Split" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("backend timeout");
    });

    // Agent error
    await user.click(screen.getByRole("button", { name: "Agent & HITL" }));
    await user.type(screen.getByLabelText("Agent prompt"), "Check milk");
    await user.click(screen.getByRole("button", { name: "Ask Agent" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Trace ID: t-504");
    });
  });
});
