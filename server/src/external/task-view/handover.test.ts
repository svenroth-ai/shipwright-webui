/*
 * handover.test.ts - the two ordered procedures of the chat <-> terminal switch, with every seam injected
 * (FR-01.86 unit 4, R-2 to R-6, R-14). No real process, store file or clock beyond a few milliseconds.
 */
import { afterEach, describe, expect, it } from "vitest";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { endHandover, isHandingOver } from "../../chat/handover-set.js";
import { switchTaskView, type HandoverChat, type HandoverDeps } from "./handover.js";

function rig(over: Partial<ExternalTask> = {}, opts: { persistError?: Error; chatExitsAfterMs?: number | null; ptyExitsAfterMs?: number | null; answerOpen?: boolean; settingChat?: boolean; ineligible?: string | null } = {}) {
  const rows = new Map<string, ExternalTask>([["t1", { taskId: "t1", sessionUuid: "u", cwd: "/x", pluginDirs: [], state: "draft", title: "T", projectId: "p", runtime: "claude", ...over } as ExternalTask]]);
  const log: string[] = [];
  let chatLive = false;
  let ptyLive = false;
  let input: number | null = null;
  let stopping: number | null = null;
  let persistFails = opts.persistError ?? null;
  const store = {
    get: (id: string) => rows.get(id),
    patch: (id: string, p: Partial<ExternalTask>) => { const r = rows.get(id); if (r) Object.assign(r, p); log.push(`patch ${JSON.stringify(p)}`); return r; },
    persist: async () => { log.push("persist"); if (persistFails) throw persistFails; },
  };
  const chat: HandoverChat = {
    isLive: () => chatLive,
    endTask: (_id, reason) => {
      log.push(`endChat ${reason}`);
      if (opts.chatExitsAfterMs !== null) setTimeout(() => { chatLive = false; }, opts.chatExitsAfterMs ?? 0);
    },
    facts: async () => ({ settingChat: opts.settingChat ?? true, ineligible: opts.ineligible ?? null, answerOpen: opts.answerOpen ?? false }),
  };
  const pty = {
    get: (id: string) => (ptyLive && id === "t1" ? {} : undefined),
    kill: async () => {
      log.push("killPty");
      stopping = 1;
      if (opts.ptyExitsAfterMs !== null) setTimeout(() => { ptyLive = false; stopping = null; }, opts.ptyExitsAfterMs ?? 0);
    },
    stoppingSince: () => stopping,
    preflight: async () => undefined,
    lastInputAt: () => input,
  };
  const deps: HandoverDeps = { store, pty, chat, waitMs: 80, pollMs: 5 };
  return {
    deps, rows, log,
    setChatLive: (v: boolean) => { chatLive = v; },
    setPty: (live: boolean, typed = false) => { ptyLive = live; input = typed ? 5 : null; },
    failPersist: (e: Error | null) => { persistFails = e; },
  };
}

afterEach(() => endHandover("t1"));

describe("to the terminal (R-4)", () => {
  // @covers FR-01.86
  it("stores the field first, then ends the chat with view_switched, then answers with the task", async () => {
    const r = rig();
    r.setChatLive(true);
    const res = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(res.status).toBe(200);
    expect((res.body.task as ExternalTask).view).toBe("terminal");
    expect(r.rows.get("t1")?.view).toBe("terminal");
    expect(r.log).toEqual(['patch {"view":"terminal"}', "persist", "endChat view_switched"]);
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("a message arriving between the store and the chat exit is refused: the field is already terminal when the chat is told to end", async () => {
    const r = rig();
    r.setChatLive(true);
    let seenWhenEnding: string | undefined;
    const orig = r.deps.chat.endTask;
    r.deps.chat.endTask = (id, reason) => { seenWhenEnding = r.rows.get("t1")?.view; orig(id, reason); };
    await switchTaskView(r.deps, "t1", "terminal", false);
    expect(seenWhenEnding).toBe("terminal");
  });

  // @covers FR-01.86
  it("asks for a confirmation while an answer runs or a request is open, and goes ahead with confirm", async () => {
    const r = rig({}, { answerOpen: true });
    const first = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(first).toMatchObject({ status: 409, body: { error: "view_switch_needs_confirm", running: "answer" } });
    expect(r.log).toEqual([]);
    expect(r.rows.get("t1")?.view).toBeUndefined();
    const second = await switchTaskView(r.deps, "t1", "terminal", true);
    expect(second.status).toBe(200);
  });

  // @covers FR-01.86
  it("times out with chat_still_running, keeps the stored value terminal and carries the task", async () => {
    const r = rig({}, { chatExitsAfterMs: null });
    r.setChatLive(true);
    const res = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("chat_still_running");
    expect((res.body.task as ExternalTask).view).toBe("terminal");
    expect(r.rows.get("t1")?.view).toBe("terminal");
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("a repeated request re-runs the end of the chat although the field already says terminal, without a second write", async () => {
    const r = rig({ view: "terminal" });
    r.setChatLive(true);
    const res = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(res.status).toBe(200);
    expect(r.log).toEqual(["endChat view_switched"]);
  });

  // @covers FR-01.86
  it("a failed write leaves the view unchanged, ends nothing and answers 409", async () => {
    const r = rig({}, { persistError: Object.assign(new Error("locked"), { code: "ELOCKED" }) });
    r.setChatLive(true);
    const res = await switchTaskView(r.deps, "t1", "terminal", false);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("view_not_saved");
    expect(r.rows.get("t1")?.view).toBeUndefined();
    expect(r.log.some((l) => l.startsWith("endChat"))).toBe(false);
    expect(isHandingOver("t1")).toBe(false);
  });
});

describe("to the chat (R-5)", () => {
  // @covers FR-01.86
  it("kills the pty, waits until it is gone, then clears the field", async () => {
    const r = rig({ view: "terminal" });
    r.setPty(true, true);
    const res = await switchTaskView(r.deps, "t1", "chat", true);
    expect(res.status).toBe(200);
    expect(r.rows.get("t1")?.view).toBeUndefined();
    expect((res.body.task as ExternalTask).view).toBeUndefined();
    expect(r.log[0]).toBe("killPty");
    expect(r.log.at(-1)).toBe("persist");
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("an unused shell needs no confirmation, a typed one does", async () => {
    const quiet = rig({ view: "terminal" });
    quiet.setPty(true, false);
    expect((await switchTaskView(quiet.deps, "t1", "chat", false)).status).toBe(200);
    const typed = rig({ view: "terminal" });
    typed.setPty(true, true);
    expect(await switchTaskView(typed.deps, "t1", "chat", false)).toMatchObject({ status: 409, body: { error: "view_switch_needs_confirm", running: "terminal" } });
    expect(typed.log).toEqual([]);
  });

  // @covers FR-01.86
  it("no pty at all: clears the field without a kill or a confirmation", async () => {
    const r = rig({ view: "terminal" });
    const res = await switchTaskView(r.deps, "t1", "chat", false);
    expect(res.status).toBe(200);
    expect(r.log.some((l) => l === "killPty")).toBe(false);
    expect(r.rows.get("t1")?.view).toBeUndefined();
  });

  // @covers FR-01.86
  it("times out with terminal_still_running and keeps the field", async () => {
    const r = rig({ view: "terminal" }, { ptyExitsAfterMs: null });
    r.setPty(true, false);
    const res = await switchTaskView(r.deps, "t1", "chat", false);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("terminal_still_running");
    expect(r.rows.get("t1")?.view).toBe("terminal");
    expect(isHandingOver("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("refuses chat_disabled when Settings does not say chat", async () => {
    const r = rig({ view: "terminal" }, { settingChat: false });
    expect(await switchTaskView(r.deps, "t1", "chat", false)).toMatchObject({ status: 409, body: { error: "chat_disabled" } });
    expect(r.rows.get("t1")?.view).toBe("terminal");
  });

  // @covers FR-01.86
  it("a failed write leaves the field terminal and answers 409", async () => {
    const r = rig({ view: "terminal" }, { persistError: new Error("disk") });
    const res = await switchTaskView(r.deps, "t1", "chat", false);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("view_not_saved");
    expect(r.rows.get("t1")?.view).toBe("terminal");
    expect(isHandingOver("t1")).toBe(false);
  });
});

describe("checks in both directions (R-6) and serialisation (R-3)", () => {
  // @covers FR-01.86
  it.each(["chat", "terminal"] as const)("an unknown task is 404, a closed one task_done, an assistant's or Codex task refused (%s)", async (view) => {
    const r = rig();
    expect((await switchTaskView(r.deps, "nope", view, true)).status).toBe(404);
    r.rows.get("t1")!.state = "done";
    expect(await switchTaskView(r.deps, "t1", view, true)).toMatchObject({ status: 409, body: { error: "task_done" } });
    r.rows.get("t1")!.state = "draft";
    const a = rig({}, { ineligible: "assistant_task" });
    expect(await switchTaskView(a.deps, "t1", view, true)).toMatchObject({ status: 409, body: { error: "assistant_task" } });
    const c = rig({}, { ineligible: "codex_task" });
    expect(await switchTaskView(c.deps, "t1", view, true)).toMatchObject({ status: 409, body: { error: "codex_task" } });
  });

  // @covers FR-01.86
  it("a second switch of the same task while one runs gets view_switching; the first is not disturbed", async () => {
    const r = rig({}, { chatExitsAfterMs: 30 });
    r.setChatLive(true);
    const first = switchTaskView(r.deps, "t1", "terminal", false);
    const second = await switchTaskView(r.deps, "t1", "chat", false);
    expect(second).toMatchObject({ status: 409, body: { error: "view_switching" } });
    expect((await first).status).toBe(200);
    expect(r.rows.get("t1")?.view).toBe("terminal");
  });

  // @covers FR-01.86
  it("the task is in the handover set while the procedure runs", async () => {
    const r = rig({}, { chatExitsAfterMs: 20 });
    r.setChatLive(true);
    const p = switchTaskView(r.deps, "t1", "terminal", false);
    await new Promise((res) => setTimeout(res, 5));
    expect(isHandingOver("t1")).toBe(true);
    await p;
    expect(isHandingOver("t1")).toBe(false);
  });
});
