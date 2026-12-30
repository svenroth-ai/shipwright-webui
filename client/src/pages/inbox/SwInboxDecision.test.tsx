/*
 * A Shipwright 2.0 entry in the Inbox. A confirmation is approved in the details,
 * where its proposal is shown; row button, three-dot menu and swipe open them. A
 * stop that only needs resuming is resumed from any of the four places. What is
 * sent, the hold after a lost reply and how a refusal reads. Invented changes only.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { listInbox, type InboxItem } from "../../lib/externalApi";
import { SwAnswerError, swErrorMayHaveRun, type SwInboxAction } from "../../lib/swInboxApi";
import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { dismissToast, getToasts } from "../../lib/undoToast";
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
const resume: SwInboxAction = { type: "resume", question: "Test failed repeatedly" };
const entry = (action: SwInboxAction | undefined): InboxItem => ({
  kind: "sw_question", taskId: KEY, sessionUuid: KEY, taskTitle: "one", projectId: "p", refId: "one", title: "Right?", text: "body",
  ...(action ? { action } : {}),
  ...(action?.type === "resume" ? { stop: "other" as const } : {}),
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
  const posts = () => fetchMock.mock.calls.filter(([url]) => /^\/api\/external\/(inbox\/sw\/|projects\/p\/sw-changes\/)/.test(String(url)));
  const read = () => act(() => client.refetchQueries({ queryKey: INBOX_QUERY_KEY }));
  return { posts, read };
}

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const rowButton = () => screen.findByTestId(`inbox-row-resume-${KEY}`);
const review = () => screen.findByTestId(`inbox-row-review-${KEY}`);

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
describe("a Shipwright 2.0 stop that only needs resuming", () => {
  const options = { action: resume };
  afterEach(() => getToasts().forEach((t) => dismissToast(t.id)));

  it("counts as awaiting the operator, not as a notice", async () => {
    renderInbox(json(200, { ok: true }), options);
    expect(await screen.findByTestId(`inbox-chip-${KEY}`)).toHaveTextContent("awaiting reply");
  });

  it("goes the task page's way, which also starts the run, and drops the row", async () => {
    const { posts } = renderInbox(json(200, { changeId: "one" }), { ...options, phone: true });
    fireEvent.click(await screen.findByTestId(`inbox-row-${KEY}-more`));
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-menu-resume`));
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-title-${KEY}`)).toBeNull());
    expect(posts().map(([url]) => url)).toEqual(["/api/external/projects/p/sw-changes/one/continue"]);
    expect(getToasts()).toEqual([]);
  });

  it("still says why when the stop is gone but the run did not go on", async () => {
    renderInbox(json(409, { error: "The change was resumed, but its run stopped at once: no model" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(button);
    await waitFor(() => expect(getToasts().map((t) => t.message)).toEqual(["The change was resumed, but its run stopped at once: no model"]));
  });

  it("shows no notice after a refusal that leaves the row", async () => {
    renderInbox(json(409, { error: "refused" }), options);
    fireEvent.click(await rowButton());
    await screen.findByTestId(`inbox-row-decision-${KEY}-error`);
    expect(getToasts()).toEqual([]);
  });

  it("resumes from the row button once and is held while in flight", async () => {
    const { posts } = renderInbox(() => new Promise<Response>(() => {}), options);
    const button = await rowButton();
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent("Resuming…");
    fireEvent.click(button);
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual(resume);
    expect(screen.queryByTestId(`inbox-detail-${KEY}`)).toBeNull();
    fireEvent.click(screen.getByTestId(`inbox-row-title-${KEY}`));
    expect(screen.getByTestId(`inbox-sw-resume-${KEY}`)).toBeDisabled();
  });

  it("offers the same Resume behind the three dots", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { ...options, phone: true });
    fireEvent.click(await screen.findByTestId(`inbox-row-${KEY}-more`));
    expect(screen.getByTestId(`inbox-row-${KEY}-menu-details`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-menu-resume`));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("offers it behind a swipe, which itself sends nothing", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { ...options, phone: true });
    swipe(await screen.findByTestId(`inbox-row-title-${KEY}`), 40, 380);
    expect(posts()).toHaveLength(0);
    await act(async () => void fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-swipe-resume`)));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("resumes from the details", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), options);
    fireEvent.click(await screen.findByTestId(`inbox-row-title-${KEY}`));
    fireEvent.click(screen.getByTestId(`inbox-sw-resume-${KEY}`));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("holds after a write that did not finish", async () => {
    renderInbox(json(409, { error: "The sw resume command did not finish.", outcomeUnknown: true }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-held`)).toBeInTheDocument();
    expect(await rowButton()).toBeDisabled();
  });

  it("shows a refusal, does not hold and does not retry", async () => {
    const { posts } = renderInbox(json(409, { error: "Commit pending changes" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-error`)).toHaveTextContent(/^Commit pending changes$/);
    await waitFor(() => expect(screen.getByTestId(`inbox-row-resume-${KEY}`)).toBeEnabled());
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-held`)).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it("drops the reason when the stop changes a second time", async () => {
    const { read } = renderInbox(json(409, { error: "refused" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([entry({ ...resume, question: "second" })]);
    fireEvent.click(button);
    await screen.findByTestId(`inbox-row-decision-${KEY}-error`);
    await waitFor(() => expect(screen.getByTestId(`inbox-row-resume-${KEY}`)).toBeEnabled());
    vi.mocked(listInbox).mockResolvedValue([entry({ ...resume, question: "third" })]);
    await read();
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-decision-${KEY}-error`)).toBeNull());
  });

  it("does not carry a refusal to a stop that appears after the entry was gone", async () => {
    const { read } = renderInbox(json(409, { error: "refused" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-resume-${KEY}`)).toBeNull());
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
    vi.mocked(listInbox).mockResolvedValue([entry({ ...resume, question: "later" })]);
    await read();
    expect(await rowButton()).toBeEnabled();
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-error`)).toBeNull();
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
