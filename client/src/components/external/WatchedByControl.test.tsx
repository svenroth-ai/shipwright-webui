/*
 * WatchedByControl.test.tsx - the "Watched by" control (assistant-sessions WU 12, AS-6): shows nothing without
 * Leadwright, sets and clears the watcher through the server (secret stays there), shows who watches and what the
 * stage means, and says a refused change in words.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../../lib/externalApi";
import { changeTaskWatch, fetchTaskWatch, type WatchView } from "../../lib/watchApi";
import { WatchedByControl, stageHint, watchErrorText } from "./WatchedByControl";

vi.mock("../../lib/watchApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/watchApi")>();
  return { ...actual, fetchTaskWatch: vi.fn(), changeTaskWatch: vi.fn() };
});

const read = vi.mocked(fetchTaskWatch);
const change = vi.mocked(changeTaskWatch);

const view = (over: Partial<WatchView> = {}): WatchView => ({
  taskId: "task-1",
  assistantId: null,
  assistantName: null,
  stage: null,
  at: null,
  candidates: [
    { id: "writer", name: "Writer", stage: "acts", status: "active" },
    { id: "planner", name: "Planner", stage: "proposes", status: "inactive" },
  ],
  ...over,
});

function renderControl() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WatchedByControl taskId="task-1" />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.clearAllMocks());

describe("WatchedByControl", () => {
  // @covers FR-01.71
  it("shows nothing without Leadwright (404 leadwright_absent) and nothing when no assistant can be chosen", async () => {
    read.mockRejectedValue(new ApiError("leadwright_absent", 404, { error: "leadwright_absent" }));
    const { container, unmount } = renderControl();
    await waitFor(() => expect(read).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
    unmount();
    read.mockResolvedValue(view({ candidates: [] }));
    const again = renderControl();
    await new Promise((r) => setTimeout(r, 20));
    expect(again.container.innerHTML).toBe("");
  });

  // @covers FR-01.71
  it("a state file that cannot be read is said, not hidden (broken is not absent)", async () => {
    read.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, { error: "leadwright_state_invalid" }));
    renderControl();
    expect((await screen.findByTestId("task-watch-error")).textContent).toContain("could not be read");
  });

  // @covers FR-01.71
  it("choosing an assistant and pressing Watch calls the server's set with its id; the stage is explained", async () => {
    read.mockResolvedValueOnce(view()).mockResolvedValue(view({ assistantId: "writer", assistantName: "Writer", stage: "acts", at: "2026-12-03T10:00:00Z" }));
    change.mockResolvedValue({ taskId: "task-1", assistantId: "writer", changed: true });
    renderControl();
    const select = (await screen.findByTestId("task-watch-select")) as HTMLSelectElement;
    expect((screen.getByTestId("task-watch-set") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(select, { target: { value: "planner" } });
    expect(screen.getByTestId("task-watch-hint").textContent).toContain("only a watcher in stage Acts sends");
    fireEvent.change(select, { target: { value: "writer" } });
    fireEvent.click(screen.getByTestId("task-watch-set"));
    await waitFor(() => expect(change).toHaveBeenCalledWith("task-1", "writer"));
    // The task now shows its watcher.
    const pill = await screen.findByTestId("task-watch-assistant");
    expect(pill.getAttribute("aria-label")).toBe("Watched by assistant Writer");
  });

  // @covers FR-01.71
  it("a watched task shows its watcher; Stop watching calls clear (assistant null)", async () => {
    read.mockResolvedValueOnce(view({ assistantId: "writer", assistantName: "Writer", stage: "acts" })).mockResolvedValue(view());
    change.mockResolvedValue({ taskId: "task-1", assistantId: null, changed: true });
    renderControl();
    expect((await screen.findByTestId("task-watch-assistant")).textContent).toContain("Writer");
    fireEvent.click(screen.getByTestId("task-watch-clear"));
    await waitFor(() => expect(change).toHaveBeenCalledWith("task-1", null));
    await screen.findByTestId("task-watch-select");
  });

  // @covers FR-01.71
  it("a refused change is said in words and the control reads what Leadwright holds again", async () => {
    read.mockResolvedValue(view());
    change.mockRejectedValue(new ApiError("not_found", 404, { error: "not_found" }));
    renderControl();
    fireEvent.change(await screen.findByTestId("task-watch-select"), { target: { value: "writer" } });
    fireEvent.click(screen.getByTestId("task-watch-set"));
    expect((await screen.findByTestId("task-watch-change-error")).textContent).toContain("does not know this task or assistant");
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  // @covers FR-01.71
  it("words: stage hints and an unknown outcome", () => {
    expect(stageHint("acts")).toContain("itself");
    expect(stageHint("watches")).toContain("never answers");
    expect(stageHint(null)).toBe("");
    expect(watchErrorText(new ApiError("leadwright_transport_failed", 502, { error: "x", outcomeUnknown: true }))).toContain("may have done it anyway");
    expect(watchErrorText(new ApiError("decision_in_progress", 409, { error: "decision_in_progress" }))).toContain("still running");
  });
});
