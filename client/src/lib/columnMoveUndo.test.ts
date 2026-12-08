import { afterEach, describe, expect, it, vi } from "vitest";

import { noteMove, offerMoveUndo } from "./columnMoveUndo";
import { dismissToast, getToasts } from "./undoToast";

afterEach(() => getToasts().forEach((t) => dismissToast(t.id)));

const flush = () => new Promise((r) => setTimeout(r, 0));

function offer(taskId: string, move: number, at: "in_progress" | "backlog" | null = "in_progress") {
  const undo = vi.fn();
  offerMoveUndo({ taskId, title: "Write the report", move, to: "in_progress", currentColumn: async () => at, undo });
  return undo;
}

// @covers FR-01.38
describe("offerMoveUndo", () => {
  it("says where the card went and undoes while it is still there", async () => {
    const undo = offer("a", noteMove("a"));
    expect(getToasts()[0]?.message).toBe("Moved “Write the report” to In progress");
    getToasts()[0]!.onUndo();
    await flush();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the card is somewhere else by now", async () => {
    const undo = offer("b", noteMove("b"), "backlog");
    getToasts()[0]!.onUndo();
    await flush();
    expect(undo).not.toHaveBeenCalled();
  });

  it("does nothing when the card cannot be read", async () => {
    const undo = offer("c", noteMove("c"), null);
    getToasts()[0]!.onUndo();
    await flush();
    expect(undo).not.toHaveBeenCalled();
  });

  it("withdraws the first toast on a second move of the same card, and its Undo is dead", async () => {
    const undo = offer("d", noteMove("d"));
    const first = getToasts()[0]!;
    noteMove("d");
    expect(getToasts()).toHaveLength(0);
    // even an already pressed Undo of the first move must not overwrite the newer column
    first.onUndo();
    await flush();
    expect(undo).not.toHaveBeenCalled();
  });

  it("offers nothing for a move that was already replaced while in flight", () => {
    const move = noteMove("e");
    noteMove("e");
    offer("e", move);
    expect(getToasts()).toHaveLength(0);
  });

  it("keeps the toasts of other cards", () => {
    offer("f", noteMove("f"));
    noteMove("g");
    expect(getToasts()).toHaveLength(1);
  });
});
