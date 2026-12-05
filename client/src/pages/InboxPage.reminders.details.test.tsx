/*
 * InboxPage.reminders.details.test.tsx - details cases of InboxPage.reminders.test (split out to keep each file under 300 lines; pure move).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import type { ReminderProjectDue } from "../lib/remindersApi";
import { makeDue, makeReminderItem } from "./inbox/__fixtures__/reminder-fixtures";
import { fetchMock, wire, renderPage } from "./InboxPage.reminders.fixtures";

vi.mock("../hooks/useExternalInbox", () => ({ useExternalInbox: vi.fn() }));
vi.mock("../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn() }));
vi.mock("../hooks/useProjects", () => ({ useProjects: vi.fn() }));
vi.mock("../hooks/useReminderMail", () => ({ useReminderMail: () => ({ data: undefined }) }));
vi.mock("./inbox/FoldReminders", async (orig) => ({
  ...(await orig<typeof import("./inbox/FoldReminders")>()),
  useFoldReminders: () => ({ reminders: [], error: null, isPending: false }),
}));
vi.mock("./inbox/AssistantItems", async (orig) => ({
  ...(await orig<typeof import("./inbox/AssistantItems")>()),
  useAssistantItems: () => ({ items: [], error: null, isPending: false }),
}));
vi.mock("../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../hooks/useReminders")>()),
  useRemindersDue: vi.fn(),
}));
vi.mock("../hooks/useProjectActions", () => ({
  useProjectActions: vi.fn((projectId: string | null) => ({
    data: { projectId, actions: [{ id: "new-iterate", label: "New iterate" }] },
    isLoading: false,
    isFetching: false,
  })),
}));
vi.mock("../components/external/NewIssueModal", () => ({
  NewIssueModal: (p: { open: boolean; projectActions?: { projectId?: string }; initialTitle?: string; initialDescription?: string; initialProjectId?: string; action: { id: string } | null }) =>
    p.open ? (
      <div data-testid="stub-new-issue" data-project={p.initialProjectId} data-action={p.action?.id}>
        <span data-testid="stub-catalog">{p.projectActions?.projectId}</span>
        <span data-testid="stub-title">{p.initialTitle}</span>
        <span data-testid="stub-desc">{p.initialDescription}</span>
      </div>
    ) : null,
}));

// @covers FR-01.76
describe("InboxPage - reminders - details", () => {
  beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("a busy reminder file says so (try again), not 'could not be started'", () => {
    wire([{ projectId: "p1", state: "store-busy" } as ReminderProjectDue]);
    renderPage();
    const b = screen.getByTestId("inbox-reminders-unavailable");
    expect(b).toHaveTextContent("busy right now");
    expect(b).not.toHaveTextContent("could not be started");
    expect(screen.queryByText(/Your inbox is clear/i)).toBeNull();
  });

  it("a reminder without a command has no Start task", () => {
    wire([makeDue({ projectId: "p1", items: [makeReminderItem()] })]);
    renderPage();
    expect(screen.queryByTestId("reminder-start-reminder-p1-rem-a41c09")).toBeNull();
  });

  it("renders hostile text as plain text in the row and the dialog: no script or bold element appears", () => {
    const title = "<b>bold</b> <script>alert(1)</script> in title";
    wire([
      makeDue({
        projectId: "p1",
        items: [makeReminderItem({ title, why: "<img src=x onerror=alert(1)>", open: "<script>alert(2)</script>", command: "<script>c()</script>" })],
      }),
    ]);
    const { container } = renderPage();
    expect(screen.getByTestId("inbox-row-title-reminder-p1-rem-a41c09")).toHaveTextContent(title);
    fireEvent.click(screen.getByTestId("inbox-row-title-reminder-p1-rem-a41c09"));
    const dialog = screen.getByTestId("inbox-detail-reminder-p1-rem-a41c09");
    expect(dialog).toHaveTextContent("<script>alert(2)</script>");
    expect(dialog).toHaveTextContent("<img src=x onerror=alert(1)>");
    for (const root of [container, document.body]) {
      expect(root.querySelector("script")).toBeNull();
      expect(root.querySelector("img[onerror]")).toBeNull();
      expect(root.querySelector("b")?.textContent ?? "").not.toBe("bold");
    }
  });

  it("the detail dialog leaves empty fields out and keeps file links as plain text, only http(s) as a link", () => {
    wire([
      makeDue({
        projectId: "p1",
        items: [
          makeReminderItem({
            decided: "Renew.",
            links: [
              { label: "Order page", kind: "url", ref: "https://example.org/order" },
              { label: "Notes", kind: "file", ref: "C:/secret/notes.md" },
            ],
          }),
        ],
      }),
    ]);
    renderPage();
    fireEvent.click(screen.getByTestId("inbox-row-title-reminder-p1-rem-a41c09"));
    const dialog = screen.getByTestId("inbox-detail-reminder-p1-rem-a41c09");
    expect(within(dialog).queryByTestId("reminder-open-reminder-p1-rem-a41c09")).toBeNull();
    expect(within(dialog).queryByTestId("reminder-command-reminder-p1-rem-a41c09")).toBeNull();
    const links = within(dialog).getByTestId("reminder-links-reminder-p1-rem-a41c09");
    expect(links.querySelectorAll("a")).toHaveLength(1);
    expect(links.querySelector("a")).toHaveAttribute("href", "https://example.org/order");
    expect(links).toHaveTextContent("C:/secret/notes.md");
  });

  it("when the reminder tool is unavailable: a red banner with Try again, never the 'inbox is clear' message", () => {
    wire([{ projectId: "p1", state: "unsupported-version", contractVersion: "2" } as ReminderProjectDue]);
    renderPage();
    expect(screen.getByTestId("inbox-reminders-unavailable")).toHaveTextContent("Reminders are unavailable.");
    expect(screen.getByTestId("inbox-reminders-unavailable")).toHaveTextContent("Shipwright WebUI");
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
    expect(screen.getByTestId("inbox-reminders-unavailable-retry")).toBeInTheDocument();
  });

  it("reminder tool not installed (standalone): no banner, empty state shows, + New reminder off with an announced reason", () => {
    const none = { state: "engine-unavailable", notInstalled: true, reason: "The reminder engine isn't installed." };
    wire([{ projectId: "p1", ...none }, { projectId: "p2", ...none }] as ReminderProjectDue[]);
    renderPage();
    expect([screen.queryByTestId("inbox-reminder-banners"), screen.queryByRole("alert")]).toEqual([null, null]);
    expect(screen.getByTestId("inbox-empty")).toBeInTheDocument();
    const btn = screen.getByTestId("inbox-new-reminder"); // focusable (aria-disabled); pressing it opens nothing
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAccessibleDescription(/Shipwright plugins/);
    fireEvent.click(btn);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("when the request itself failed it is the same unavailable banner", () => {
    wire([], { isError: true });
    renderPage();
    expect(screen.getByTestId("inbox-reminders-unavailable")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
  });

  it("triageError: an orange banner next to the reminders that were read", () => {
    wire([makeDue({ projectId: "p1", state: "degraded", triageError: "triage.jsonl: unreadable at line 12", items: [makeReminderItem()] })]);
    renderPage();
    expect(screen.getByTestId("inbox-reminders-triage-error")).toHaveTextContent("could not be checked");
    expect(screen.getByTestId("inbox-reminders-triage-error")).toHaveTextContent("triage.jsonl: unreadable at line 12");
    expect(screen.getByTestId("inbox-card-reminder-p1-rem-a41c09")).toBeInTheDocument();
  });

  it("damaged lines: a banner and a pill with the count, only above 0", () => {
    wire([makeDue({ projectId: "p1", state: "degraded", reminderCorruptLines: 2, items: [makeReminderItem()] })]);
    renderPage();
    expect(screen.getByTestId("inbox-reminders-damaged")).toHaveTextContent("2 lines in the reminder file are damaged");
    expect(screen.getByTestId("inbox-filter-damaged")).toHaveTextContent("2 damaged reminder lines");
  });

  it("no damaged-line notice when the count is 0, and nothing due is the honest empty state", () => {
    wire([makeDue({ projectId: "p1" })]);
    renderPage();
    expect(screen.queryByTestId("inbox-reminders-damaged")).toBeNull();
    expect(screen.getByTestId("inbox-empty")).toBeInTheDocument();
  });
});
