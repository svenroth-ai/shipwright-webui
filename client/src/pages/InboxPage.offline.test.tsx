/*
 * The Inbox while the app cannot reach its server (FR-01.38, unit pwa): one calm line, no "Loading…", no count, no
 * retry card; and the normal page once it is online again.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import InboxPage from "./InboxPage";
import { useExternalInbox } from "../hooks/useExternalInbox";
import { useExternalTasks } from "../hooks/useExternalTasks";

vi.mock("../hooks/useExternalInbox", () => ({ useExternalInbox: vi.fn(() => ({ data: undefined, isLoading: true })) }));
vi.mock("../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn(() => ({ data: undefined, isLoading: true })) }));
vi.mock("../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: undefined, isLoading: true, isError: true, refetch: vi.fn() })),
}));
vi.mock("../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../hooks/useLaunchTask", () => ({ useLaunchTask: vi.fn(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })) }));

afterEach(() => {
  vi.restoreAllMocks();
  document.head.querySelectorAll('meta[name="shipwright-offline"]').forEach((m) => m.remove());
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// @covers FR-01.38
describe("Inbox without a server", () => {
  it("online and still loading, the page shows its skeleton and its count", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    renderPage();
    expect(screen.getByTestId("inbox-skeleton")).toBeInTheDocument(); // the skeleton (FR-01.64) is the loading state
    expect(screen.getByTestId("inbox-header-count")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-offline-note")).toBeNull();
  });

  it.each([
    ["offline", () => vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false)],
    [
      "online with the stored shell",
      () => {
        vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
        const m = document.createElement("meta");
        m.name = "shipwright-offline";
        m.content = "1";
        document.head.append(m);
      },
    ],
  ])("%s: one calm line, no loading, no count, no retry card", (_name, away) => {
    away();
    renderPage();
    expect(screen.getByTestId("inbox-offline-note")).toBeInTheDocument();
    // in the card the empty Inbox uses, so the line reads on the photo at every size
    expect(screen.getByTestId("inbox-offline-card")).toHaveClass("inbox-card", "inbox-empty-card");
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.queryByTestId("inbox-header-count")).toBeNull();
    expect(screen.queryByTestId("inbox-reminders-unavailable")).toBeNull();
    expect(screen.queryByTestId("inbox-empty-state")).toBeNull();
  });

  it("offline with entries already loaded keeps them and their count, and shows no note", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    vi.mocked(useExternalInbox).mockReturnValue({
      data: [{ kind: "text_question", taskId: "t1", sessionUuid: "s1", taskTitle: "Fix it", questionId: "q1", questionText: "Proceed?", bestEffort: true }],
      isLoading: false,
    } as unknown as ReturnType<typeof useExternalInbox>);
    vi.mocked(useExternalTasks).mockReturnValue({
      data: [{ taskId: "t1", sessionUuid: "s1", cwd: "/x", pluginDirs: [], title: "Fix it", projectId: "p1", state: "active", createdAt: "2026-04-20T00:00:00Z", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } }],
      isLoading: false,
    } as unknown as ReturnType<typeof useExternalTasks>);
    renderPage();
    expect(screen.queryByTestId("inbox-offline-note")).toBeNull();
    expect(screen.getByTestId("inbox-header-count")).toHaveTextContent("(1 open)");
    expect(screen.queryByText("Loading…")).toBeNull();
  });
});
