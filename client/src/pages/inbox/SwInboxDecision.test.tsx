/*
 * A Shipwright 2.0 confirmation decides in the places an assistant item does:
 * row button, three-dot menu, swipe, details. What is sent, the hold after a
 * lost reply and how a refusal reads. Invented changes only.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { listInbox, type InboxItem } from "../../lib/externalApi";
import { SwAnswerError, swErrorMayHaveRun, type SwInboxAction } from "../../lib/swInboxApi";
import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { installViewport } from "../../test/viewport";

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

const KEY = "swq:p:change:one";
const confirm: SwInboxAction = { type: "confirm", decisionId: "d", digest: "abc", shown: "h", fingerprint: "f1" };
const entry = (action: SwInboxAction | undefined): InboxItem => ({
  kind: "sw_question", taskId: KEY, sessionUuid: KEY, taskTitle: "one", projectId: "p", refId: "one", title: "Right?", text: "body",
  ...(action ? { action } : {}),
});

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  vi.unstubAllGlobals();
  vi.mocked(listInbox).mockReset();
});

function renderInbox(reply: () => Promise<Response>, { phone = false, action = confirm as SwInboxAction } = {}) {
  if (phone) restore = installViewport({ width: 390, touch: true });
  vi.mocked(listInbox).mockResolvedValue([entry(action)]);
  const fetchMock = vi.fn((..._args: unknown[]) => reply());
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const posts = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith("/api/external/inbox/sw/"));
  const read = () => act(() => client.refetchQueries({ queryKey: INBOX_QUERY_KEY }));
  return { posts, read };
}

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const rowButton = () => screen.findByTestId(`inbox-row-approve-${KEY}`);

/** jsdom has no PointerEvent: one that carries what the swipe reads. */
function swipe(el: Element, from: number, to: number) {
  for (const [type, x] of [["pointerdown", from], ["pointermove", to], ["pointerup", to]] as const) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 100 });
    Object.defineProperties(event, { pointerType: { value: "touch" }, pointerId: { value: 1 } });
    fireEvent(el, event);
  }
}

// @covers FR-01.04
describe("a Shipwright 2.0 confirmation in the Inbox", () => {
  it("approves from the row button once, with the fingerprint that was shown", async () => {
    const { posts } = renderInbox(() => new Promise<Response>(() => {})); // still on its way
    const button = await rowButton();
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent("Approving…");
    fireEvent.click(button);
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual(confirm);
    expect(screen.queryByTestId(`inbox-detail-${KEY}`)).toBeNull();
  });

  it("offers the same Approve behind the three dots", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { phone: true });
    fireEvent.click(await screen.findByTestId(`inbox-row-${KEY}-more`));
    fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-menu-approve`));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("offers it behind a swipe, which itself sends nothing", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { phone: true });
    swipe(await screen.findByTestId(`inbox-row-title-${KEY}`), 40, 380);
    const button = screen.getByTestId(`inbox-row-${KEY}-swipe-approve`);
    expect(posts()).toHaveLength(0);
    await act(async () => void fireEvent.click(button));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("stays held in row and details after a lost reply until the list is read, and never sends again", async () => {
    const { posts, read } = renderInbox(() => Promise.reject(new TypeError("Failed to fetch")));
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-held`)).toBeInTheDocument();
    expect(await rowButton()).toBeDisabled();
    fireEvent.click(screen.getByTestId(`inbox-row-title-${KEY}`));
    expect(screen.getByTestId(`inbox-sw-approve-${KEY}`)).toBeDisabled();
    expect(screen.getByTestId(`inbox-sw-decision-${KEY}-held`)).toBeInTheDocument();
    vi.mocked(listInbox).mockResolvedValue([entry(confirm)]);
    await new Promise((r) => setTimeout(r, 5));
    await read();
    await waitFor(() => expect(screen.getByTestId(`inbox-sw-approve-${KEY}`)).toBeEnabled());
    expect(await rowButton()).toBeEnabled();
    expect(posts()).toHaveLength(1);
  });

  it("holds after a write that did not finish", async () => {
    renderInbox(json(409, { error: "The sw decide command did not finish.", outcomeUnknown: true }));
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-held`)).toBeInTheDocument();
  });

  it("does not hold after a plain refusal, even while the list cannot be read", async () => {
    renderInbox(json(409, { error: "plan reviews are pending" }));
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-error`)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId(`inbox-row-approve-${KEY}`)).toBeEnabled());
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-held`)).toBeNull();
  });

  it("drops the reason when the text changes a second time", async () => {
    const { read } = renderInbox(json(409, { error: "out of date" }));
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([entry({ ...confirm, fingerprint: "f2" })]);
    fireEvent.click(button);
    await screen.findByTestId(`inbox-row-decision-${KEY}-error`);
    await waitFor(() => expect(screen.getByTestId(`inbox-row-approve-${KEY}`)).toBeEnabled());
    vi.mocked(listInbox).mockResolvedValue([entry({ ...confirm, fingerprint: "f3" })]);
    await read();
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-decision-${KEY}-error`)).toBeNull());
  });

  it("does not carry a refusal to a confirmation that appears after the entry was gone", async () => {
    const { read } = renderInbox(json(409, { error: "refused" }));
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-approve-${KEY}`)).toBeNull());
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
    vi.mocked(listInbox).mockResolvedValue([entry({ ...confirm, fingerprint: "f9" })]);
    await read();
    expect(await rowButton()).toBeEnabled();
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-error`)).toBeNull();
  });

  it("counts only a reply that may have run as such", () => {
    const at = (status: number, code = "", unknown = false) => new SwAnswerError("x", status, false, unknown, code);
    expect([new TypeError("x"), at(409, "", true), at(502)].map(swErrorMayHaveRun)).toEqual([true, true, true]);
    const refused = [at(409), at(503, "operator_route_unavailable"), at(503, "operator_route_audit_unavailable")];
    expect(refused.map(swErrorMayHaveRun)).toEqual([false, false, false]);
  });

  it("shows an out-of-date refusal, reads the list again and keeps the reason over the new text", async () => {
    const refusal = "The shown confirmation text is out of date; export status again.";
    renderInbox(json(409, { error: refusal }));
    const button = await rowButton();
    const reads = vi.mocked(listInbox).mock.calls.length;
    vi.mocked(listInbox).mockResolvedValue([entry({ ...confirm, fingerprint: "f2" })]);
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-error`)).toHaveTextContent(`Couldn't approve — ${refusal}`);
    await waitFor(() => expect(vi.mocked(listInbox).mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.getByTestId(`inbox-row-approve-${KEY}`)).toBeEnabled());
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-held`)).toBeNull();
    expect(screen.getByTestId(`inbox-row-decision-${KEY}-error`)).toBeInTheDocument();
  });

  it("leaves a stop that needs a written answer to the details", async () => {
    renderInbox(json(200, { ok: true }), { action: { type: "answer", decisionId: "a", question: "Which?" } });
    await screen.findByTestId(`inbox-row-title-${KEY}`);
    expect(screen.queryByTestId(`inbox-row-approve-${KEY}`)).toBeNull();
    fireEvent.click(screen.getByTestId(`inbox-row-title-${KEY}`));
    expect(screen.getByRole("button", { name: "Send answer" })).toBeInTheDocument();
  });
});
