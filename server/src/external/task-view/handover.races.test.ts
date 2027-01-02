/*
 * handover.races.test.ts - the races of the chat <-> terminal switch (FR-01.86 unit 4, code review round 1):
 * the answer that starts during the write, one deadline for the way to the chat, a task deleted during a wait,
 * and the sockets of a tab left on the terminal.
 */
import { afterEach, describe, expect, it } from "vitest";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { endHandover, isHandingOver } from "../../chat/handover-set.js";
import { switchTaskView, type HandoverChat, type HandoverDeps } from "./handover.js";

afterEach(() => endHandover("t1"));

function rig(over: { view?: "terminal"; persist?: () => Promise<void>; persistFailsFromCall?: number; kill?: () => Promise<void>; preflight?: () => Promise<void>; ptyLive?: boolean; chatStaysLive?: boolean } = {}) {
  const rows = new Map<string, ExternalTask>([["t1", { taskId: "t1", sessionUuid: "u", cwd: "/x", pluginDirs: [], state: "draft", title: "T", projectId: "p", runtime: "claude", ...(over.view ? { view: over.view } : {}) } as ExternalTask]]);
  const log: string[] = [];
  const st = { answerOpenNow: false, chatLive: true, ptyLive: over.ptyLive ?? false };
  let persistCalls = 0;
  const store = {
    get: (id: string) => rows.get(id),
    patch: (id: string, p: Partial<ExternalTask>) => { const r = rows.get(id); if (r) Object.assign(r, p); log.push(`patch ${JSON.stringify(p)}`); return r; },
    persist: over.persist ?? (async () => { log.push("persist"); persistCalls++; if (over.persistFailsFromCall !== undefined && persistCalls >= over.persistFailsFromCall) throw new Error("disk"); }),
  };
  const chat: HandoverChat = {
    isLive: () => st.chatLive,
    endTask: (_id, reason) => { log.push(`endChat ${reason}`); if (!over.chatStaysLive) st.chatLive = false; },
    facts: async () => ({ settingChat: true, ineligible: null, answerOpen: false }),
    answerOpenNow: () => st.answerOpenNow,
  };
  const pty = {
    get: (id: string) => (st.ptyLive && id === "t1" ? {} : undefined),
    kill: over.kill ?? (async () => { log.push("killPty"); st.ptyLive = false; }),
    stoppingSince: () => null,
    preflight: over.preflight ?? (async () => undefined),
  };
  const deps: HandoverDeps = { store, pty, chat, closeTerminalSockets: (id) => log.push(`closeSockets ${id}`), waitMs: 60, pollMs: 5 };
  return { deps, rows, log, st };
}

describe("a turn that starts while the switch is in flight", () => {
  // @covers FR-01.86
  it("is not ended without a question: the field is put back and the answer asks", async () => {
    const r = rig({ persist: async () => { r.log.push("persist"); r.st.answerOpenNow = true; } });
    const res = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(res).toMatchObject({ status: 409, body: { error: "view_switch_needs_confirm", running: "answer" } });
    expect(r.log.some((l) => l.startsWith("endChat"))).toBe(false);
    expect(r.rows.get("t1")?.view).toBeUndefined();
    expect(r.log.filter((l) => l === "persist")).toHaveLength(2); // stored, then put back
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("with confirm it is ended as asked", async () => {
    const r = rig();
    r.st.answerOpenNow = true;
    expect((await switchTaskView(r.deps, "t1", "terminal", true)).status).toBe(200);
    expect(r.log).toContain("endChat view_switched");
  });
});

describe("one deadline for the way to the chat", () => {
  // @covers FR-01.86
  it("a kill that never resolves answers terminal_still_running with the field unchanged and the set released", async () => {
    const r = rig({ view: "terminal", ptyLive: true, kill: () => new Promise<void>(() => undefined) });
    const t0 = Date.now();
    const res = await switchTaskView(r.deps, "t1", "chat", true);
    expect(res).toMatchObject({ status: 409, body: { error: "terminal_still_running" } });
    expect(Date.now() - t0).toBeLessThan(500);
    expect(r.rows.get("t1")?.view).toBe("terminal");
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("a preflight that never resolves is bounded by the same deadline", async () => {
    const r = rig({ view: "terminal", ptyLive: false, preflight: () => new Promise<void>(() => undefined) });
    const t0 = Date.now();
    const res = await switchTaskView(r.deps, "t1", "chat", true);
    expect(res).toMatchObject({ status: 409, body: { error: "terminal_still_running" } });
    expect(Date.now() - t0).toBeLessThan(500);
    expect(r.rows.get("t1")?.view).toBe("terminal");
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("closes the task's terminal sockets only after the field is cleared", async () => {
    const r = rig({ view: "terminal", ptyLive: true });
    expect((await switchTaskView(r.deps, "t1", "chat", true)).status).toBe(200);
    const i = r.log.indexOf("closeSockets t1");
    expect(i).toBeGreaterThan(r.log.indexOf("persist"));
    expect(r.log[0]).toBe("killPty");
  });

  // @covers FR-01.86
  it("a refusal closes no socket", async () => {
    const r = rig({ view: "terminal", ptyLive: true, kill: () => new Promise<void>(() => undefined) });
    await switchTaskView(r.deps, "t1", "chat", true);
    expect(r.log.some((l) => l.startsWith("closeSockets"))).toBe(false);
  });
});

describe("a task deleted during a wait", () => {
  // @covers FR-01.86
  it("to the terminal: 404 task_not_found, not a throw (also when the chat will not leave)", async () => {
    const r = rig({ chatStaysLive: true });
    r.deps.chat.endTask = () => { r.rows.delete("t1"); };
    expect(await switchTaskView(r.deps, "t1", "terminal", true)).toEqual({ status: 404, body: { error: "task_not_found" } });
    const q = rig();
    q.deps.chat.endTask = () => { q.rows.delete("t1"); q.st.chatLive = false; };
    expect((await switchTaskView(q.deps, "t1", "terminal", true)).status).toBe(404);
  });

  // @covers FR-01.86
  it("to the chat: 404 when the task vanished while the pty was stopping", async () => {
    const r = rig({ view: "terminal", ptyLive: true, kill: async () => { r.rows.delete("t1"); r.st.ptyLive = false; } });
    expect(await switchTaskView(r.deps, "t1", "chat", true)).toEqual({ status: 404, body: { error: "task_not_found" } });
    expect(isHandingOver("t1")).toBe(false);
  });
});

describe("the way to the terminal when the chat does not end (R-16d)", () => {
  // @covers FR-01.86
  it("puts the field back and answers 409 chat_still_running without the task", async () => {
    const r = rig({ chatStaysLive: true });
    const res = await switchTaskView(r.deps, "t1", "terminal", true);
    expect(res).toEqual({ status: 409, body: { error: "chat_still_running" } });
    expect(r.rows.get("t1")?.view).toBeUndefined();
    expect(r.log.filter((l) => l === "persist")).toHaveLength(2);
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("when putting the field back fails too (the store fails twice), the answer carries the stored task", async () => {
    const r = rig({ chatStaysLive: true, persistFailsFromCall: 2 });
    const res = await switchTaskView(r.deps, "t1", "terminal", true);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("chat_still_running");
    expect((res.body.task as ExternalTask).view).toBe("terminal");
    expect(r.rows.get("t1")?.view).toBe("terminal");
  });

  // @covers FR-01.86
  it("a failed undo in the re-check before ending the chat also carries the stored task", async () => {
    let calls = 0;
    const r = rig({ persist: async () => { calls++; r.log.push("persist"); r.st.answerOpenNow = true; if (calls >= 2) throw new Error("disk"); } });
    const res = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("view_not_saved");
    expect((res.body.task as ExternalTask).view).toBe("terminal");
    expect(r.log.some((l) => l.startsWith("endChat"))).toBe(false);
  });
});

describe("R-19 final: the task changes while the facts are read; a probe that comes too late", () => {
  // @covers FR-01.86
  it.each([
    ["claimedBy", { claimedBy: "a1" }, "assistant_task"],
    ["runtime codex with Codextender", { runtime: "codex", codexIntegrationMode: "codextender" }, "codex_task"],
  ])("a task that becomes %s while the facts read is pending: refused, nothing ended, nothing stored", async (_n, change, code) => {
    for (const dir of ["terminal", "chat"] as const) {
      const r = rig({ view: dir === "chat" ? "terminal" : undefined });
      const facts = r.deps.chat.facts;
      r.deps.chat.facts = async (t) => { const f = await facts(t); Object.assign(r.rows.get("t1")!, change); return f; };
      const res = await switchTaskView(r.deps, "t1", dir, true);
      expect(res).toMatchObject({ status: 409, body: { error: code } });
      expect(r.log).toEqual([]); // no patch, persist, end or kill
      expect(isHandingOver("t1")).toBe(false);
    }
  });

  // @covers FR-01.86
  it("a preflight that answers after the deadline is not read as 'pty gone'", async () => {
    const r = rig({ preflight: () => new Promise<void>((res) => setTimeout(res, 300)) });
    const res = await switchTaskView(r.deps, "t1", "chat", true);
    expect(res).toMatchObject({ status: 409, body: { error: "terminal_still_running" } });
    expect(r.rows.get("t1")?.view).toBeUndefined();
    expect(r.log.some((l) => l.startsWith("patch"))).toBe(false);
  });

  // @covers FR-01.86
  it("an expired deadline is not 'gone' even when the probe would answer at once", async () => {
    const r = rig({ ptyLive: true, view: "terminal" }); // the kill answers at once
    r.deps.waitMs = 0;
    const res = await switchTaskView(r.deps, "t1", "chat", true);
    expect(res).toMatchObject({ status: 409, body: { error: "terminal_still_running" } });
    expect(r.rows.get("t1")?.view).toBe("terminal");
  });
});
