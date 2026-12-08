/*
 * @covers FR-01.38
 * Phone and tablet: a column move offers Undo once it succeeded; a failed move,
 * a reopening move and the desktop never do.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDoneGuard } from "./useDoneGuard";
import { setBoardColumn } from "../../lib/boardColumnApi";
import { getTask, type ExternalTask } from "../../lib/externalApi";
import { reopenTask } from "../../lib/taskReopenApi";
import { dismissToast, getToasts } from "../../lib/undoToast";
import { installViewport } from "../../test/viewport";

vi.mock("../../lib/boardColumnApi", async (orig) => ({
  ...(await orig<typeof import("../../lib/boardColumnApi")>()),
  setBoardColumn: vi.fn(),
}));
vi.mock("../../lib/externalApi", async (orig) => ({
  ...(await orig<typeof import("../../lib/externalApi")>()),
  getTask: vi.fn(),
}));
vi.mock("../../lib/taskReopenApi", () => ({ reopenTask: vi.fn() }));

const task = (id: string, extra: Partial<ExternalTask> = {}) =>
  ({ taskId: id, title: id, state: "draft", boardColumn: "backlog", ...extra }) as unknown as ExternalTask;

let restore: () => void = () => {};
let qc: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);

beforeEach(() => {
  vi.clearAllMocks();
  qc = new QueryClient();
  vi.mocked(setBoardColumn).mockResolvedValue(task("x"));
  restore = installViewport({ width: 390, touch: true });
});
afterEach(() => {
  restore();
  getToasts().forEach((t) => dismissToast(t.id));
});

const guard = () => renderHook(() => useDoneGuard(), { wrapper }).result;

// @covers FR-01.38
describe("useDoneGuard undo", () => {
  it("offers Undo after the move succeeded and moves the card back", async () => {
    vi.mocked(getTask).mockResolvedValue(task("u1", { boardColumn: "in_progress" }));
    const g = guard();
    act(() => g.current.move(task("u1"), "in_progress"));
    await waitFor(() => expect(getToasts()).toHaveLength(1));
    act(() => getToasts()[0]!.onUndo!());
    await waitFor(() => expect(setBoardColumn).toHaveBeenLastCalledWith("u1", "backlog"));
    expect(reopenTask).not.toHaveBeenCalled();
  });

  it("offers nothing when the move failed", async () => {
    vi.mocked(setBoardColumn).mockRejectedValue(new Error("locked"));
    const g = guard();
    act(() => g.current.move(task("u2"), "in_progress"));
    await waitFor(() => expect(setBoardColumn).toHaveBeenCalled());
    await act(async () => {});
    expect(getToasts()).toHaveLength(0);
  });

  it("offers nothing for a move that reopens a finished task", async () => {
    vi.mocked(reopenTask).mockResolvedValue(task("u3") as never);
    const g = guard();
    act(() => g.current.move(task("u3", { state: "done", boardColumn: "done" }), "backlog"));
    await waitFor(() => expect(reopenTask).toHaveBeenCalled());
    await act(async () => {});
    expect(getToasts()).toHaveLength(0);
  });

  it("offers nothing when the way back would lead into Done", async () => {
    const g = guard();
    act(() => g.current.move(task("u5", { state: "active", boardColumn: "done" }), "in_progress"));
    await waitFor(() => expect(setBoardColumn).toHaveBeenCalled());
    await act(async () => {});
    expect(getToasts()).toHaveLength(0);
  });

  it("does not pull a card out of Done once it has been finished meanwhile", async () => {
    vi.mocked(getTask).mockResolvedValue(task("u6", { state: "done", boardColumn: "done" }));
    const g = guard();
    act(() => g.current.move(task("u6", { state: "idle", boardColumn: "in_progress" }), "done"));
    await waitFor(() => expect(getToasts()).toHaveLength(1));
    act(() => getToasts()[0]!.onUndo!());
    await act(async () => {});
    expect(setBoardColumn).toHaveBeenCalledTimes(1);
  });

  it("offers nothing on a mouse desktop", async () => {
    restore();
    restore = installViewport({ width: 1440 });
    const g = guard();
    act(() => g.current.move(task("u4"), "in_progress"));
    await waitFor(() => expect(setBoardColumn).toHaveBeenCalled());
    await act(async () => {});
    expect(getToasts()).toHaveLength(0);
  });
});
