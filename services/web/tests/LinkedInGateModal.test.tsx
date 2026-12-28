import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMarketOpsClient } from "../src/api/client.ts";
import { App } from "../src/App.tsx";
import { ConsumerAgentView } from "../src/components/ConsumerAgentView.tsx";
import {
  GATE_STORAGE_KEYS,
  LINKEDIN_URL,
  isValidAuthorLinkedIn,
} from "../src/components/LinkedInGateModal.tsx";

function setupClient() {
  const client = createMarketOpsClient({
    ingestionBaseUrl: "/api/ingestion",
    agentBaseUrl: "/api/agent",
  });
  vi.spyOn(client, "askAgent").mockResolvedValue({
    traceId: "trace-gate",
    data: {
      status: "completed",
      answer: "Ok.",
      traceId: "trace-gate",
      auditEvents: [],
    },
  });
  return client;
}

async function submitAsk(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole("textbox", { name: "Message" }), text);
  await user.click(screen.getByRole("button", { name: "Send message" }));
}

describe("LinkedInGateModal", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("validates author handle and LinkedIn URL variants", () => {
    expect(isValidAuthorLinkedIn("efgalione")).toBe(true);
    expect(isValidAuthorLinkedIn("EFGALIONE")).toBe(true);
    expect(isValidAuthorLinkedIn("https://www.linkedin.com/in/efgalione/")).toBe(true);
    expect(isValidAuthorLinkedIn("https://linkedin.com/in/efgalione")).toBe(true);
    expect(isValidAuthorLinkedIn("")).toBe(false);
    expect(isValidAuthorLinkedIn("https://linkedin.com/in/other")).toBe(false);
  });

  it("opens after 2 asks, validates efgalione, and persists verified + admin", async () => {
    const user = userEvent.setup();
    const onAdminUnlock = vi.fn();
    render(<ConsumerAgentView client={setupClient()} onAdminUnlock={onAdminUnlock} />);

    await submitAsk(user, "Ask 1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await submitAsk(user, "Ask 2");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unlock" }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(LINKEDIN_URL);
    expect(screen.getByRole("link", { name: LINKEDIN_URL })).toHaveAttribute("href", LINKEDIN_URL);

    await user.type(screen.getByLabelText("Author LinkedIn"), "efgalione");
    await user.click(screen.getByRole("button", { name: "Unlock" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(GATE_STORAGE_KEYS.verified)).toBe("true");
    expect(window.localStorage.getItem(GATE_STORAGE_KEYS.admin)).toBe("true");
    expect(onAdminUnlock).toHaveBeenCalledTimes(1);
  });

  it("re-opens on ask 3 when dismissed without answering", async () => {
    const user = userEvent.setup();
    render(<ConsumerAgentView client={setupClient()} />);

    await submitAsk(user, "Ask 1");
    await submitAsk(user, "Ask 2");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(GATE_STORAGE_KEYS.verified)).toBeNull();

    await submitAsk(user, "Ask 3");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("falls back to in-memory state when localStorage throws", async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    render(<ConsumerAgentView client={setupClient()} />);
    await submitAsk(user, "Ask 1");
    await submitAsk(user, "Ask 2");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.type(
      screen.getByLabelText("Author LinkedIn"),
      "https://linkedin.com/in/efgalione"
    );
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await submitAsk(user, "Ask 3");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("skips modal when already verified in localStorage", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(GATE_STORAGE_KEYS.verified, "true");
    window.localStorage.setItem(GATE_STORAGE_KEYS.admin, "true");

    render(<ConsumerAgentView client={setupClient()} />);
    await submitAsk(user, "Ask 1");
    await submitAsk(user, "Ask 2");
    await submitAsk(user, "Ask 3");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reveals Admin button in App only after LinkedIn verification", async () => {
    const user = userEvent.setup();
    render(<App client={setupClient()} />);
    expect(screen.queryByRole("button", { name: "Admin" })).not.toBeInTheDocument();

    await submitAsk(user, "Ask 1");
    await submitAsk(user, "Ask 2");
    await user.type(screen.getByLabelText("Author LinkedIn"), "efgalione");
    await user.click(screen.getByRole("button", { name: "Unlock" }));

    expect(screen.getByRole("button", { name: "Admin" })).toBeInTheDocument();
  });
});
