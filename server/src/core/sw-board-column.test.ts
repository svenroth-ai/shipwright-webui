/* The board column of a Shipwright 2.0 change's card: the user's own, kept in the WebUI's data folder (FR-01.01). */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { swTaskCards } from "./sw-board.js";
import { createSwBoardStore, swCardColumn } from "./sw-board-store.js";
import type { SwStatus } from "./sw-status-reader.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const change = (id: string, over: object = {}) => ({
  id, intent: id, next_step: "implement", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null, ...over,
});
const delivery = { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc" };

let dir = "";
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "sw-column-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the kept column", () => {
  // @covers FR-01.01
  it("is read again by a new server, beside the board fields, and neither write drops the other", async () => {
    const store = createSwBoardStore(dir);
    await store.save("/p", "one", { priority: "P1" });
    await store.saveColumn("/p", "one", { column: "backlog", delivered: false });
    await store.saveColumn("/p", "two", { column: "done", delivered: true });
    await store.save("/p", "one", { priority: "P2" });
    const again = createSwBoardStore(dir);
    expect(again.load("/p")).toEqual({ one: { priority: "P2" } });
    expect(again.columns("/p")).toEqual({ one: { column: "backlog", delivered: false }, two: { column: "done", delivered: true } });
    expect(again.columns("/other")).toEqual({});
    await again.remove("/p");
    expect(again.columns("/p")).toEqual({});
  });

  // @covers FR-01.01
  it("keeps both of two moves made at once, and ignores an entry with no column", async () => {
    const store = createSwBoardStore(dir);
    await Promise.all([
      store.saveColumn("/p", "one", { column: "done", delivered: false }),
      store.saveColumn("/p", "two", { column: "backlog", delivered: false }),
    ]);
    expect(Object.keys(store.columns("/p"))).toEqual(["one", "two"]);
    await store.saveColumn("/p", "bad", { column: "nowhere" as never, delivered: false });
    expect(Object.keys(store.columns("/p"))).toEqual(["one", "two"]);
  });

  // @covers FR-01.01
  it("says when it could not be kept", async () => {
    const blocked = path.join(dir, "a-file");
    writeFileSync(blocked, "x");
    await expect(createSwBoardStore(blocked).saveColumn("/p", "one", { column: "done", delivered: false })).rejects.toThrow();
  });
});

describe("the column a card shows", () => {
  // @covers FR-01.01
  it.each([
    ["nobody moved it", undefined, false, undefined],
    ["it was placed", { column: "done", delivered: false }, false, "done"],
    ["it was delivered after it was placed", { column: "backlog", delivered: false }, true, "done"],
    ["it was placed after its delivery", { column: "backlog", delivered: true }, true, "backlog"],
  ] as const)("when %s", (_name, placed, delivered, expected) => {
    expect(swCardColumn(placed, delivered)).toBe(expected);
  });

  // @covers FR-01.01
  it("leaves the state as Shipwright reports it", async () => {
    const store = createSwBoardStore(dir);
    await store.saveColumn(project.path, "moved", { column: "done", delivered: false });
    await store.saveColumn(project.path, "shipped", { column: "in_progress", delivered: false });
    await store.saveColumn(project.path, "taken-out", { column: "backlog", delivered: true });
    const status = {
      schema_version: 1,
      changes: [change("moved"), change("untouched"), change("shipped", { delivery }), change("taken-out", { delivery })],
    } as unknown as SwStatus;
    const cards = swTaskCards(project, { status, error: null }, store, dir);
    expect(cards.map((c) => [c.title, c.boardColumn, c.state])).toEqual([
      ["moved", "done", "active"],
      ["untouched", undefined, "active"],
      ["shipped", "done", "done"],
      ["taken-out", "backlog", "done"],
    ]);
  });
});
