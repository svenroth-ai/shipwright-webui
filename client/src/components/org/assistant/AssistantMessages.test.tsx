/*
 * AssistantMessages.test.tsx — the messages between assistants under "Doing now" on an assistant's page
 * (assistant-sessions WU 7, AS-17): both pages list one message, in the right direction; nothing shows while there
 * are none; a failed read says so; the component only reads (it has no write call).
 */
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantMessages } from "./AssistantMessages";
import { fetchAssistantMessages, type AssistantMessageView } from "../../../lib/itemsApi";
import { ApiError } from "../../../lib/externalApi";

vi.mock("../../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/itemsApi")>();
  return { ...actual, fetchAssistantMessages: vi.fn() };
});
const fetchMessages = vi.mocked(fetchAssistantMessages);

const message = (over: Partial<AssistantMessageView> = {}): AssistantMessageView => ({
  id: "m1",
  fromId: "planner",
  fromName: "Content planner",
  toId: "writer",
  toName: "Content writer",
  about: null,
  text: "Can we publish like this?",
  at: "2026-12-02T10:00:00Z",
  round: 1,
  state: "sent",
  ...over,
});

function renderFor(id: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AssistantMessages id={id} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.clearAllMocks());

describe("AssistantMessages", () => {
  // @covers FR-01.71
  it("given a message between two assistants, both pages list it: the sender's as sent, the recipient's as received", async () => {
    fetchMessages.mockResolvedValue({ messages: [message()], total: 1 });
    const sender = renderFor("planner");
    const sent = await screen.findByTestId("assistant-message-m1");
    expect(sent.getAttribute("data-direction")).toBe("sent");
    expect(sent.textContent).toContain("Message to Content writer");
    expect(sent.textContent).toContain("Can we publish like this?");
    expect(sent.textContent).toContain("delivered");
    expect(fetchMessages).toHaveBeenCalledWith("planner");
    sender.unmount();
    renderFor("writer");
    const received = await screen.findByTestId("assistant-message-m1");
    expect(received.getAttribute("data-direction")).toBe("received");
    expect(received.textContent).toContain("Message from Content planner");
    expect(fetchMessages).toHaveBeenCalledWith("writer");
  });

  // @covers FR-01.71
  it("names the output a message is about, says a held one waits for the operator, and counts the ones not shown", async () => {
    fetchMessages.mockResolvedValue({ messages: [message({ about: "Content plan", state: "proposed", text: "x".repeat(50) })], total: 31 });
    renderFor("planner");
    const row = await screen.findByTestId("assistant-message-m1");
    expect(row.textContent).toContain("about Content plan");
    expect(within(row).getByText("waits for your OK")).toBeTruthy();
    expect(screen.getByTestId("assistant-messages-more").textContent).toContain("newest 1 of 31");
  });

  // @covers FR-01.71
  it("shows nothing while there are no messages and says so in one line when they cannot be read", async () => {
    fetchMessages.mockResolvedValueOnce({ messages: [], total: 0 });
    const empty = renderFor("planner");
    await vi.waitFor(() => expect(fetchMessages).toHaveBeenCalled());
    expect(empty.container.textContent).toBe("");
    empty.unmount();
    fetchMessages.mockRejectedValueOnce(new ApiError("leadwright_not_configured", 503, { error: "leadwright_not_configured" }));
    renderFor("planner");
    expect((await screen.findByTestId("assistant-messages-error")).textContent).toContain("could not be read");
  });
});
