/*
 * A Shipwright 2.0 entry in the Inbox: a confirmation is approved in the details,
 * where its proposal is shown (row button, three-dot menu and swipe open them),
 * and how a written answer and the reply rules behave. Invented changes only.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { listInbox } from "../../lib/externalApi";
import { SwAnswerError, swErrorMayHaveRun, type SwInboxAction } from "../../lib/swInboxApi";
import { KEY, confirm, entry, renderInbox, json, review, swipe } from "./swInbox.testHarness";

vi.mock("../../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
vi.mock("../../lib/externalApi", async (orig) => ({ ...(await orig<typeof import("../../lib/externalApi")>()), listInbox: vi.fn() }));
vi.mock("../../lib/itemsApi", async (orig) => ({ ...(await orig<typeof import("../../lib/itemsApi")>()), fetchAssistantItems: vi.fn(async () => ({ items: [] })) }));
vi.mock("../../lib/learningsApi", async (orig) => ({ ...(await orig<typeof import("../../lib/learningsApi")>()), fetchFoldReminders: vi.fn(async () => ({ reminders: [] })) }));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: { projects: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
}));
vi.mock("../../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [], isLoading: false })) }));

// @covers FR-01.04
describe("a Shipwright 2.0 confirmation in the Inbox", () => {
  it("opens the details from the row button and approves there, once, with the fingerprint that was shown", async () => {
    const { posts } = renderInbox(() => new Promise<Response>(() => {})); // still on its way
    fireEvent.click(await review());
    expect(posts()).toHaveLength(0);
    expect(screen.queryByTestId(`inbox-row-approve-${KEY}`)).toBeNull();
    const button = screen.getByTestId(`inbox-sw-approve-${KEY}`);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent("Approving…");
    fireEvent.click(button);
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual(confirm);
  });

  it("offers Review behind the three dots, in place of Open details, and sends nothing", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { phone: true });
    fireEvent.click(await screen.findByTestId(`inbox-row-${KEY}-more`));
    expect(screen.queryByTestId(`inbox-row-${KEY}-menu-approve`)).toBeNull();
    expect(screen.queryByTestId(`inbox-row-${KEY}-menu-details`)).toBeNull();
    fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-menu-review`));
    expect(await screen.findByTestId(`inbox-sw-approve-${KEY}`)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("offers Review behind a swipe, which opens the details and sends nothing", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { phone: true });
    swipe(await screen.findByTestId(`inbox-row-title-${KEY}`), 40, 380);
    expect(screen.queryByTestId(`inbox-row-${KEY}-swipe-approve`)).toBeNull();
    await act(async () => void fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-swipe-review`)));
    expect(await screen.findByTestId(`inbox-sw-approve-${KEY}`)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("stays held in the details and says so on the row after a lost reply, and never sends again", async () => {
    const { posts, read } = renderInbox(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(await review());
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(screen.getByTestId(`inbox-sw-approve-${KEY}`));
    expect(await screen.findByTestId(`inbox-sw-decision-${KEY}-held`)).toBeInTheDocument();
    expect(screen.getByTestId(`inbox-sw-approve-${KEY}`)).toBeDisabled();
    expect(screen.getByTestId(`inbox-row-decision-${KEY}-held`)).toBeInTheDocument();
    vi.mocked(listInbox).mockResolvedValue([entry(confirm)]);
    await new Promise((r) => setTimeout(r, 5));
    await read();
    await waitFor(() => expect(screen.getByTestId(`inbox-sw-approve-${KEY}`)).toBeEnabled());
    expect(posts()).toHaveLength(1);
  });

  it("shows an out-of-date refusal, reads the list again and keeps the reason over the new text", async () => {
    const refusal = "The shown confirmation text is out of date; export status again.";
    renderInbox(json(409, { error: refusal }));
    fireEvent.click(await review());
    const reads = vi.mocked(listInbox).mock.calls.length;
    vi.mocked(listInbox).mockResolvedValue([entry({ ...confirm, fingerprint: "f2" })]);
    fireEvent.click(screen.getByTestId(`inbox-sw-approve-${KEY}`));
    expect(await screen.findByTestId(`inbox-sw-error-${KEY}`)).toHaveTextContent(`Couldn't approve — ${refusal}`);
    await waitFor(() => expect(vi.mocked(listInbox).mock.calls.length).toBeGreaterThan(reads));
    // The new text swapped in under the open details: Approve comes back only after a moment.
    expect(await screen.findByTestId(`inbox-sw-decision-${KEY}-note`)).toHaveTextContent("The proposal has changed.");
    await waitFor(() => expect(screen.getByTestId(`inbox-sw-approve-${KEY}`)).toBeEnabled(), { timeout: 4000 });
    expect(screen.queryByTestId(`inbox-sw-decision-${KEY}-held`)).toBeNull();
    expect(screen.getByTestId(`inbox-sw-error-${KEY}`)).toBeInTheDocument();
  });
});

// @covers FR-01.04
describe("a proposal that changes under the open details", () => {
  it("says so and takes no tap until the new text has been shown for a moment", async () => {
    const { posts, read } = renderInbox(json(200, { ok: true }));
    fireEvent.click(await review());
    const button = screen.getByTestId(`inbox-sw-approve-${KEY}`);
    expect(screen.queryByTestId(`inbox-sw-decision-${KEY}-note`)).toBeNull();
    const next = { ...confirm, fingerprint: "f2" } as SwInboxAction;
    vi.mocked(listInbox).mockResolvedValue([entry(next)]);
    await read();
    expect(await screen.findByTestId(`inbox-sw-decision-${KEY}-note`)).toHaveTextContent("The proposal has changed.");
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(posts()).toHaveLength(0);
    await waitFor(() => expect(button).toBeEnabled(), { timeout: 4000 });
    fireEvent.click(button);
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual(next);
  });
});

// @covers FR-01.04
describe("a Shipwright 2.0 stop that needs a written answer, and the reply rules", () => {
  it("leaves the answer to the details", async () => {
    renderInbox(json(200, { ok: true }), { action: { type: "answer", decisionId: "a", question: "Which?" } });
    await screen.findByTestId(`inbox-row-title-${KEY}`);
    expect(screen.queryByTestId(`inbox-row-resume-${KEY}`)).toBeNull();
    expect(screen.queryByTestId(`inbox-row-review-${KEY}`)).toBeNull();
    fireEvent.click(screen.getByTestId(`inbox-row-title-${KEY}`));
    expect(screen.getByRole("button", { name: "Send answer" })).toBeInTheDocument();
  });

  it("counts only a reply that may have run as such", () => {
    const at = (status: number, code = "", unknown = false) => new SwAnswerError("x", status, false, unknown, code);
    expect([new TypeError("x"), at(409, "", true), at(502)].map(swErrorMayHaveRun)).toEqual([true, true, true]);
    const refused = [at(409), at(503, "operator_route_unavailable"), at(503, "operator_route_audit_unavailable")];
    expect(refused.map(swErrorMayHaveRun)).toEqual([false, false, false]);
  });
});
