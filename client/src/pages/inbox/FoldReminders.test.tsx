/*
 * FoldReminders.test.tsx — the Inbox's reminder to fold what an assistant
 * learned (assistant-sessions WU 10, AS-16, decision 10). The reminders come
 * from Leadwright's open fold items, which Leadwright keeps open exactly while
 * an assistant has five or more unfolded lines.
 */
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, type Query } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { useFoldReminders } from "./FoldReminders";
import { fetchFoldReminders, learningKeys } from "../../lib/learningsApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
vi.mock("../../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/learningsApi")>();
  return { ...actual, fetchFoldReminders: vi.fn() };
});
vi.mock("../../hooks/useExternalInbox", () => ({ useExternalInbox: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: { projects: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
}));
vi.mock("../../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useLaunchTask", () => ({ useLaunchTask: vi.fn(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })) }));

const reminders = vi.mocked(fetchFoldReminders);

function renderInbox(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("Inbox fold reminder (WU 10)", () => {
  // @covers FR-01.71
  it("given an assistant with five unfolded lines, shows the reminder with a link to its page and counts it as open", async () => {
    reminders.mockResolvedValue({ reminders: [{ itemId: "item-1", assistantId: "planner", assistantName: "Content planner", at: "2026-12-01T08:00:00Z" }] });
    renderInbox();
    const row = await screen.findByTestId("inbox-fold-reminder-planner");
    expect(row.textContent).toContain("Content planner has five or more learnings awaiting review.");
    expect(screen.getByTestId("inbox-fold-reminder-open-planner").getAttribute("href")).toBe("/org/assistants/planner?tab=learning&review=confirmed");
    await waitFor(() => expect(screen.getByTestId("inbox-header-count").textContent).toBe("(1 open)"));
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
  });

  // @covers FR-01.71
  it("given four unfolded lines (no open fold item), shows no reminder and the empty Inbox", async () => {
    reminders.mockResolvedValue({ reminders: [] });
    renderInbox();
    expect(await screen.findByTestId("inbox-empty")).toBeTruthy();
    expect(screen.queryByTestId("inbox-fold-reminders")).toBeNull();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(0 open)");
  });

  // @covers FR-01.71
  it("shows nothing at all without Leadwright, and says so when its state file is broken (broken is not absent)", async () => {
    reminders.mockRejectedValue(new ApiError("leadwright_absent", 404, { error: "leadwright_absent" }));
    const { unmount } = renderInbox();
    expect(await screen.findByTestId("inbox-empty")).toBeTruthy();
    expect(screen.queryByTestId("inbox-fold-reminders-error")).toBeNull();
    unmount();
    reminders.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, { error: "leadwright_state_invalid" }));
    renderInbox();
    expect((await screen.findByTestId("inbox-fold-reminders-error")).textContent).toMatch(/state file could not be read/);
  });

  // @covers FR-01.71
  it("drops a reminder it showed once Leadwright's state is gone or broken on the next read", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    reminders.mockResolvedValue({ reminders: [{ itemId: "item-1", assistantId: "planner", assistantName: "Content planner", at: "2026-12-01T08:00:00Z" }] });
    renderInbox(qc);
    await screen.findByTestId("inbox-fold-reminder-planner");
    reminders.mockRejectedValue(new ApiError("leadwright_absent", 404, { error: "leadwright_absent" }));
    await act(async () => qc.refetchQueries());
    await waitFor(() => expect(screen.queryByTestId("inbox-fold-reminder-planner")).toBeNull());
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(0 open)");
    reminders.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, { error: "leadwright_state_invalid" }));
    await act(async () => qc.refetchQueries());
    expect(await screen.findByTestId("inbox-fold-reminders-error")).toBeTruthy();
    expect(screen.queryByTestId("inbox-fold-reminder-planner")).toBeNull();
  });

  // @covers FR-01.71
  it("stays quiet when the server is bound beyond loopback and refuses every Org route", async () => {
    reminders.mockRejectedValue(new ApiError("host_not_allowed", 403, { error: "host_not_allowed" }));
    renderInbox();
    expect(await screen.findByTestId("inbox-empty")).toBeTruthy();
    await waitFor(() => expect(reminders).toHaveBeenCalled());
    expect(screen.queryByTestId("inbox-fold-reminders")).toBeNull();
  });

  // @covers FR-01.71
  it("adds no banner of its own when the request never reached the server", async () => {
    reminders.mockRejectedValue(new TypeError("Failed to fetch"));
    renderInbox();
    expect(await screen.findByTestId("inbox-empty")).toBeTruthy();
    expect(screen.queryByTestId("inbox-fold-reminders")).toBeNull();
  });
});

describe("the reminder poll (WU 14C, from the WU 10 review)", () => {
  const intervalFor = (qc: QueryClient, error: unknown) => {
    const options = qc.getQueryCache().find({ queryKey: learningKeys.reminders })!.options as unknown as { refetchInterval: (q: Pick<Query, "state">) => number | false | undefined };
    const every = options.refetchInterval;
    return every({ state: { error } } as Pick<Query, "state">);
  };

  // @covers FR-01.71
  it("keeps a slow poll while Leadwright's state file is absent, stops only for a host that never serves the Org routes, and polls normally otherwise", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    reminders.mockResolvedValue({ reminders: [] });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    renderHook(() => useFoldReminders(), { wrapper });
    await waitFor(() => expect(reminders).toHaveBeenCalled());
    const normal = intervalFor(qc, null);
    expect(normal).toBe(30_000);
    const slow = intervalFor(qc, new ApiError("leadwright_absent", 404, { error: "leadwright_absent" }));
    expect(typeof slow).toBe("number");
    expect(slow as number).toBeGreaterThan(normal as number);
    expect(intervalFor(qc, new ApiError("host_not_allowed", 403, { error: "host_not_allowed" }))).toBe(false);
    expect(intervalFor(qc, new ApiError("leadwright_state_invalid", 502, { error: "x" }))).toBe(30_000);
    expect(intervalFor(qc, new TypeError("Failed to fetch"))).toBe(30_000);
  });
});
