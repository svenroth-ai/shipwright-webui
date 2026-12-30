/*
 * The answer controls of a Shipwright 2.0 question in the Inbox details:
 * what is sent, and how a refusal reads. Invented changes only.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { SwActionPanel } from "./SwActionPanel";

const item = (action: SwQuestionInboxItem["action"]): SwQuestionInboxItem => ({
  kind: "sw_question", taskId: "swq:p:k", sessionUuid: "swq:p:k", taskTitle: "one", projectId: "p", refId: "one",
  title: "Right?", text: "body", action,
});
const renderPanel = (value: SwQuestionInboxItem) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SwActionPanel item={value} itemKey="k" />
    </QueryClientProvider>,
  );
const respond = (status: number, body: unknown) => {
  const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const sent = (fetchMock: ReturnType<typeof respond>) => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return [url, JSON.parse(String(init.body))];
};

describe("SwActionPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  // @covers FR-01.04
  it("approves with the decision and digest that were shown", async () => {
    const fetchMock = respond(200, { ok: true });
    renderPanel(item({ type: "confirm", decisionId: "d", digest: "abc", shown: "h" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent(fetchMock)).toEqual(["/api/external/inbox/sw/p/one", { type: "confirm", decisionId: "d", digest: "abc", shown: "h" }]);
  });

  // @covers FR-01.04
  it("sends the written answer once and shows a refusal as worded", async () => {
    const fetchMock = respond(409, { error: "Commit pending changes:\nx" });
    renderPanel(item({ type: "answer", decisionId: "a", question: "Which?" }));
    const send = screen.getByRole("button", { name: "Send answer" });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: " Left. " } });
    fireEvent.click(send);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't send your answer — Commit pending changes: x");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent(fetchMock)[1]).toEqual({ type: "answer", decisionId: "a", question: "Which?", answer: "Left." });
    expect(screen.getByLabelText("Your answer")).toHaveValue(" Left. ");
  });

  // @covers FR-01.04
  it("locks the answer once the decision is recorded and only resume failed", async () => {
    respond(409, { error: "The decision is recorded, but resuming the change failed: x", recorded: true });
    renderPanel(item({ type: "answer", decisionId: "a", question: "Recorded?" }));
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Left." } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^The decision is recorded, but resuming/);
    expect(screen.getByRole("button", { name: "Send answer" })).toBeDisabled();
    expect(screen.getByLabelText("Your answer")).toHaveAttribute("readonly");
  });

  // @covers FR-01.04
  it("offers nothing for a read-only entry", () => {
    const { container } = renderPanel(item(undefined));
    expect(container).toBeEmptyDOMElement();
  });
});
