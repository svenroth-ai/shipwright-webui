/*
 * FR-01.04.AC01 — a waiting AskUserQuestion row can be dismissed (restored by
 * iterate-2026-12-17-lost-controls). Dismiss is offered for the ask_tool kind
 * only; it POSTs the tool-use id and leaves everything else to the next list
 * refresh. Without the fix none of these controls exist.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dismissInboxItem = vi.fn((_id: string) => Promise.resolve());
vi.mock("../../lib/externalApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/externalApi")>()),
  dismissInboxItem: (id: string) => dismissInboxItem(id),
}));

import type { AskToolInboxItem, ExternalTask, InboxItem } from "../../lib/externalApi";
import { InboxCard } from "./InboxCard";

const TASK = {
  taskId: "task-A", sessionUuid: "sess-A", cwd: "/tmp", pluginDirs: [], title: "task-A", projectId: "proj-a",
  state: "active", createdAt: "2026-04-20T00:00:00Z",
  inbox: { pendingToolUseIds: ["tu-A"], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
} as ExternalTask;
const base = { taskId: "task-A", sessionUuid: "sess-A", taskTitle: "task-A", bestEffort: true as const };
const ASK: AskToolInboxItem = { ...base, kind: "ask_tool", toolUseId: "tu-A", toolName: "AskUserQuestion", input: { parts: [{ question: "Pick one", options: ["JWT"] }] } };
const OTHERS: InboxItem[] = [
  { ...base, kind: "text_question", questionId: "q-A", questionText: "How now?" },
  { ...base, kind: "terminal_prompt", promptText: "1. A\n2. B" },
  { ...base, kind: "phase_gate", promptText: "A phase is paused." } as InboxItem,
];

let lastClient: QueryClient;
function renderCard(item: InboxItem) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastClient = qc;
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InboxCard item={item} task={TASK} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Inbox dismiss for a waiting AskUserQuestion", () => {
  beforeEach(() => dismissInboxItem.mockClear());

  // @covers FR-01.04
  it("offers Dismiss in the row's action menu and sends the tool-use id", async () => {
    renderCard(ASK);
    fireEvent.click(screen.getByTestId("inbox-row-tu-A-more"));
    const dismiss = await screen.findByTestId("inbox-row-tu-A-menu-dismiss");
    expect(dismiss).toHaveTextContent("Dismiss");
    fireEvent.click(dismiss);
    await waitFor(() => expect(dismissInboxItem).toHaveBeenCalledWith("tu-A"));
  });

  // @covers FR-01.04
  it("offers Dismiss in the details too and closes them", async () => {
    renderCard(ASK);
    fireEvent.click(screen.getByTestId("inbox-row-title-tu-A"));
    fireEvent.click(screen.getByTestId("inbox-dismiss-tu-A"));
    await waitFor(() => expect(dismissInboxItem).toHaveBeenCalledWith("tu-A"));
    expect(screen.queryByTestId("inbox-dismiss-tu-A")).toBeNull();
  });

  // @covers FR-01.04
  it("keeps the details open and says so when the request fails, and sends one POST per click", async () => {
    dismissInboxItem.mockRejectedValueOnce(new Error("boom"));
    renderCard(ASK);
    fireEvent.click(screen.getByTestId("inbox-row-title-tu-A"));
    fireEvent.click(screen.getByTestId("inbox-dismiss-tu-A"));
    expect(await screen.findByTestId("inbox-dismiss-error-tu-A")).toBeInTheDocument();
    expect(screen.getByTestId("inbox-dismiss-tu-A")).toBeInTheDocument();
    expect(dismissInboxItem).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.04
  it("refreshes the list also when the request fails (the question may have been answered in the terminal meanwhile)", async () => {
    dismissInboxItem.mockRejectedValueOnce(new Error("404"));
    renderCard(ASK);
    const invalidate = vi.spyOn(lastClient, "invalidateQueries");
    fireEvent.click(screen.getByTestId("inbox-row-title-tu-A"));
    fireEvent.click(screen.getByTestId("inbox-dismiss-tu-A"));
    await screen.findByTestId("inbox-dismiss-error-tu-A");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["external-inbox"] });
  });

  // @covers FR-01.04
  it.each(OTHERS.map((i) => [i.kind, i] as const))("a %s row offers no Dismiss", async (_kind, item) => {
    renderCard(item);
    fireEvent.click(screen.getByTestId(/^inbox-row-.*-more$/));
    await screen.findByTestId(/-menu-details$/);
    expect(screen.queryByTestId(/-menu-dismiss$/)).toBeNull();
    expect(screen.queryByTestId(/^inbox-dismiss-/)).toBeNull();
  });
});
