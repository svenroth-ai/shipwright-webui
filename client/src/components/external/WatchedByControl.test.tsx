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

function renderControl(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), placement: "row" | "panel" = "row") {
  return render(
    <QueryClientProvider client={client}>
      <WatchedByControl taskId="task-1" placement={placement} />
    </QueryClientProvider>,
  );
}

const watched = () => view({ assistantId: "writer", assistantName: "Writer", stage: "acts", at: "2026-12-03T10:00:00Z" });
const chip = () => screen.findByTestId("task-watch-chip");
const openMenu = async () => {
  fireEvent.click(await chip());
  return screen.findByTestId("task-watch-menu");
};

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
  it("the chip says who watches and opens the choices with each stage explained before choosing", async () => {
    read.mockResolvedValue(view());
    renderControl();
    expect((await chip()).textContent).toContain("Watched by nobody");
    expect(screen.queryByTestId("task-watch-menu")).toBeNull();
    const menu = await openMenu();
    expect(menu.textContent).toContain("Nobody");
    expect(screen.getByTestId("task-watch-option-writer").textContent).toContain("Writer (acts)");
    expect(screen.getByTestId("task-watch-option-planner").textContent).toContain("Planner (proposes, inactive)");
    expect(screen.getByTestId("task-watch-none").getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId("task-watch-hint-acts").textContent).toBe(stageHint("acts"));
    expect(screen.getByTestId("task-watch-hint-proposes").textContent).toContain("only a watcher in stage Acts sends");
  });

  // @covers FR-01.71
  it("choosing an assistant calls the server's set with its id and the chip names it", async () => {
    read.mockResolvedValueOnce(view()).mockResolvedValue(watched());
    change.mockResolvedValue({ taskId: "task-1", assistantId: "writer", changed: true });
    renderControl();
    await openMenu();
    fireEvent.click(screen.getByTestId("task-watch-option-writer"));
    await waitFor(() => expect(change).toHaveBeenCalledWith("task-1", "writer"));
    await waitFor(async () => expect((await chip()).textContent).toContain("Watched by Writer"));
    expect(screen.queryByTestId("task-watch-menu")).toBeNull();
  });

  // @covers FR-01.71
  it("Nobody stops the watcher; picking the current choice again changes nothing", async () => {
    read.mockResolvedValueOnce(watched()).mockResolvedValue(view());
    change.mockResolvedValue({ taskId: "task-1", assistantId: null, changed: true });
    renderControl();
    expect((await chip()).textContent).toContain("Watched by Writer");
    await openMenu();
    fireEvent.click(screen.getByTestId("task-watch-option-writer"));
    expect(change).not.toHaveBeenCalled();
    await openMenu();
    fireEvent.click(screen.getByTestId("task-watch-none"));
    await waitFor(() => expect(change).toHaveBeenCalledWith("task-1", null));
    await waitFor(async () => expect((await chip()).textContent).toContain("Watched by nobody"));
  });

  // @covers FR-01.71
  it("a watcher that is no longer offered stays listed as the current choice", async () => {
    read.mockResolvedValue(view({ assistantId: "gone", assistantName: "Old hand", stage: "watches" }));
    renderControl();
    await openMenu();
    expect(screen.getByTestId("task-watch-option-gone").getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId("task-watch-hint-watches").textContent).toBe(stageHint("watches"));
  });

  // @covers FR-01.71
  it("a refused change is said in words, can be dismissed, and Leadwright is read again", async () => {
    read.mockResolvedValue(view());
    change.mockRejectedValue(new ApiError("not_found", 404, { error: "not_found" }));
    renderControl();
    await openMenu();
    fireEvent.click(screen.getByTestId("task-watch-option-writer"));
    expect((await screen.findByTestId("task-watch-change-error")).textContent).toContain("does not know this task or assistant");
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(2));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByTestId("task-watch-change-error")).toBeNull());
  });

  // @covers FR-01.71
  it("keeps the chip and says the change error when the read after it fails too", async () => {
    read.mockResolvedValueOnce(view()).mockRejectedValue(new ApiError("leadwright_state_invalid", 502, { error: "leadwright_state_invalid" }));
    change.mockRejectedValue(new ApiError("not_found", 404, { error: "not_found" }));
    renderControl();
    await openMenu();
    fireEvent.click(screen.getByTestId("task-watch-option-writer"));
    expect((await screen.findByTestId("task-watch-change-error")).textContent).toContain("does not know this task or assistant");
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("task-watch-chip")).toBeTruthy();
    expect(screen.getByTestId("task-watch-change-error")).toBeTruthy();
    expect(screen.queryByTestId("task-watch-error")).toBeNull();
  });

  // @covers FR-01.71
  it("a running change and its error survive the control moving to its other place", async () => {
    read.mockResolvedValue(view());
    let reject: (e: unknown) => void = () => {};
    change.mockReturnValue(new Promise((_, r) => (reject = r)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = renderControl(client);
    await openMenu();
    fireEvent.click(screen.getByTestId("task-watch-option-writer"));
    await waitFor(() => expect(change).toHaveBeenCalled());
    first.unmount();
    renderControl(client, "panel");
    const moved = await chip();
    expect(moved.textContent).toContain("Setting…");
    expect(moved.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(moved);
    expect(screen.queryByTestId("task-watch-menu")).toBeNull();
    reject(new ApiError("decision_in_progress", 409, { error: "decision_in_progress" }));
    expect((await screen.findByTestId("task-watch-change-error")).textContent).toContain("still running");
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
