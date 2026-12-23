/*
 * chat-room.test.ts - which chat makes room for a start at the limit (FR-01.86, unit 4c: AC-1, AC-3, AC-5, E-1, E-2, E-3, E-8).
 */
import { describe, expect, it } from "vitest";

import { answerOpenIn, isResting, makeRoom, pickToMakeRoom, type RoomEntry } from "./chat-room.js";
import { ChatRefusal } from "./chat-types.js";

interface Over { status?: string; pending?: boolean; unconfirmed?: boolean; listeners?: number; last?: number; live?: boolean; starting?: boolean; ending?: boolean; ended?: boolean }
const entry = (taskId: string, o: Over = {}): RoomEntry => ({
  taskId,
  proc: o.live === false ? null : { hasExited: false },
  starting: o.starting ? Promise.resolve() : null,
  discardOnExit: o.ending ?? false,
  lastActivity: o.last ?? 0,
  session: { meta: () => ({ status: o.status ?? "idle" }) as never, hasPending: () => o.pending ?? false, hasUnconfirmedSend: () => o.unconfirmed ?? false, isEnded: o.ended ?? false, listenerCount: o.listeners ?? 0 },
});

// @covers FR-01.86
describe("pickToMakeRoom", () => {
  it("below the limit nothing is ended", () => {
    expect(pickToMakeRoom([entry("a"), entry("b")], "self", 3)).toEqual({ kind: "enough" });
  });

  it("at the limit the resting chat longest without activity is ended", () => {
    const list = [entry("a", { last: 30, listeners: 0 }), entry("b", { last: 10, listeners: 0 }), entry("c", { last: 20, listeners: 0 })];
    expect(pickToMakeRoom(list, "self", 3)).toEqual({ kind: "end", taskId: "b" });
  });

  it("a chat without an attached page goes before an older one with a page", () => {
    const list = [entry("old-with-page", { last: 1, listeners: 1 }), entry("newer-no-page", { last: 50, listeners: 0 })];
    expect(pickToMakeRoom(list, "self", 2)).toEqual({ kind: "end", taskId: "newer-no-page" });
  });

  it("when every resting chat has a page, the one longest without activity is ended", () => {
    const list = [entry("a", { last: 9, listeners: 1 }), entry("b", { last: 3, listeners: 2 })];
    expect(pickToMakeRoom(list, "self", 2)).toEqual({ kind: "end", taskId: "b" });
  });

  it("a chat that is working is never picked; with none resting the start is full and reports how many work (AC-3)", () => {
    const list = [entry("run", { status: "running" }), entry("start", { starting: true, live: false }), entry("ask", { pending: true })];
    expect(pickToMakeRoom(list, "self", 3)).toEqual({ kind: "full", working: 3 });
  });

  it("an unconfirmed sent message counts as working (E-8)", () => {
    expect(answerOpenIn(entry("a", { unconfirmed: true }).session)).toBe(true);
    expect(pickToMakeRoom([entry("a", { unconfirmed: true })], "self", 1)).toEqual({ kind: "full", working: 1 });
  });

  it("ended and ending chats do not count and are never picked (E-2)", () => {
    const list = [entry("dying", { ending: true }), entry("ended", { ended: true }), entry("live", { last: 5 })];
    expect(pickToMakeRoom(list, "self", 2)).toEqual({ kind: "enough" });
    expect(pickToMakeRoom([entry("dying", { ending: true }), entry("live", { last: 5 })], "self", 1)).toEqual({ kind: "end", taskId: "live" });
  });

  it("an entry that is being ended (discardOnExit) or whose session ended, with a live process, is neither counted nor picked", () => {
    expect(pickToMakeRoom([entry("dying", { ending: true })], "self", 1)).toEqual({ kind: "enough" });
    expect(pickToMakeRoom([entry("ended", { ended: true })], "self", 1)).toEqual({ kind: "enough" });
    expect(isResting(entry("dying", { ending: true }))).toBe(false);
    expect(isResting(entry("ended", { ended: true }))).toBe(false);
    expect(isResting(entry("fine"))).toBe(true);
  });

  it("a registered start counts whatever the session status is (an ended chat that restarts)", () => {
    const restarting = entry("restart", { ended: true, starting: true, live: false });
    expect(pickToMakeRoom([restarting], "self", 1)).toEqual({ kind: "full", working: 1 });
    expect(pickToMakeRoom([entry("x", { ending: true, starting: true, live: false })], "self", 1)).toEqual({ kind: "enough" });
  });

  it("chats without a process and without a start do not count", () => {
    expect(pickToMakeRoom([entry("idle", { live: false })], "self", 1)).toEqual({ kind: "enough" });
  });

  it("the starting task's own entry is never counted or picked (E-3)", () => {
    const list = [entry("self", { last: 1 }), entry("other", { last: 99 })];
    expect(pickToMakeRoom(list, "self", 2)).toEqual({ kind: "enough" });
    expect(pickToMakeRoom(list, "self", 1)).toEqual({ kind: "end", taskId: "other" });
  });
});

// @covers FR-01.86
describe("makeRoom", () => {
  it("ends the picked chat once, through the given end path (E-9)", () => {
    const ended: string[] = [];
    makeRoom([entry("a", { last: 2 }), entry("b", { last: 1 })], "self", 2, (id) => ended.push(id));
    expect(ended).toEqual(["b"]);
  });

  it("throws too_many_chats naming the working count and ends nothing (AC-3)", () => {
    const ended: string[] = [];
    let err: unknown;
    try { makeRoom([entry("a", { status: "running" }), entry("b", { status: "running" })], "self", 2, (id) => ended.push(id)); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ChatRefusal);
    expect((err as ChatRefusal).code).toBe("too_many_chats");
    expect((err as ChatRefusal).message).toMatch(/2 chats are working/);
    expect((err as ChatRefusal).message).toMatch(/wait/i);
    expect(ended).toEqual([]);
  });

  it("does nothing below the limit", () => {
    const ended: string[] = [];
    makeRoom([entry("a")], "self", 2, (id) => ended.push(id));
    expect(ended).toEqual([]);
  });
});

// @covers FR-01.86
describe("Remote Control at the limit (E-1, E-a)", () => {
  const remote = (...ids: string[]) => (id: string) => ids.includes(id);

  it("a chat without Remote Control goes first, even with an open page against a remote one without", () => {
    const list = [entry("remote", { last: 1, listeners: 0 }), entry("plain", { last: 50, listeners: 1 })];
    expect(pickToMakeRoom(list, "self", 2, remote("remote"))).toEqual({ kind: "end", taskId: "plain" });
  });

  it("when every resting chat has Remote Control on, the existing order holds", () => {
    const list = [entry("a", { last: 9 }), entry("b", { last: 3 }), entry("c", { last: 1, listeners: 1 })];
    expect(pickToMakeRoom(list, "self", 3, remote("a", "b", "c"))).toEqual({ kind: "end", taskId: "b" });
  });

  it("a remote chat that is working is never picked", () => {
    const list = [entry("busy", { status: "running" }), entry("asking", { pending: true })];
    expect(pickToMakeRoom(list, "self", 2, remote("busy"))).toEqual({ kind: "full", working: 2 });
  });

  it("makeRoom passes the predicate on", () => {
    const ended: string[] = [];
    makeRoom([entry("a", { last: 1 }), entry("b", { last: 2 })], "self", 2, (id) => ended.push(id), remote("a"));
    expect(ended).toEqual(["b"]);
  });
});
