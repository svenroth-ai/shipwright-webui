/*
 * codex-review-fixes.test.ts — what the independent review of the Codex chat found (FR-01.86): one client per start,
 * the live Codextender setting, what a file card writes, the task state per turn and the child's environment.
 */
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import { ChatManager } from "../../chat-manager.js";
import { checkStart, upgradeRefusal } from "../../chat-checks.js";
import { noteCodexMode } from "../../codex-mode.js";
import { installChatRuntime } from "../../chat-registry.js";
import { taskShownAsChat } from "../../task-view.js";
import { harness, sendAs } from "../../chat-test-deps.js";
import { CHAT_LIMITS } from "../../chat-limits.js";
import { resolveCodexIntegrationModeForLaunch } from "../../../external/launch/runtime-chokepoint.js";
import { PtyStrandedError } from "../../../terminal/pty-create-gate.js";
import { withLiveSession } from "../../../external/_shared/helpers.js";
import { markTaskTurn } from "../../../external/launch/launch-mark.js";
import { registerTasksPatch } from "../../../external/tasks/patch.js";
import { fakeAppServer, settle } from "./fake-app-server.js";
import { current, setup } from "./setup.js";

const production = vi.hoisted(() => ({ on: false }));
vi.mock("../../chat-drivers.js", async (actual) => {
  const real = await actual<typeof import("../../chat-drivers.js")>();
  return { driverFor: (task: never, ports: never) => (production.on ? real.driverFor(task, ports) : current.driver()) };
});
vi.mock("../codex-cli.js", async (actual) => ({
  ...(await actual<typeof import("../codex-cli.js")>()),
  resolveCodex: () => ({ file: "codex", prefix: [] }),
  probeCodexVersion: () => "codex-cli 0.171.0",
}));

const CHANGE = "item/fileChange/requestApproval";
const card = (t: ReturnType<typeof setup>) => t.session().items.findLast((i) => i.kind === "permission")! as never as { input: Record<string, string> };

afterEach(() => {
  production.on = false;
  noteCodexMode(undefined);
  installChatRuntime(null);
});

/** A production chat of one draft, whose programs are recorded. */
function draft(runtime: "claude" | "codex") {
  production.on = true;
  const server = fakeAppServer();
  const h = harness({ runtime });
  const spawned: { file: string; args: string[] }[] = [];
  h.deps.spawn = (file, args, opts) => {
    spawned.push({ file, args });
    return server.spawn(file, args, opts);
  };
  const mgr = new ChatManager(h.deps);
  const edit = (to: "claude" | "codex") => h.tasks.set("t1", { ...h.tasks.get("t1")!, runtime: to });
  return { h, mgr, spawned, edit };
}

describe("a draft whose runtime is edited while its chat is open", () => {
  it.each([["claude", "codex"], ["codex", "claude"]] as const)("never starts with the other client's arguments: %s -> %s", async (from, to) => { // @covers FR-01.86
    const t = draft(from);
    t.mgr.attach("t1", () => undefined);
    t.edit(to);
    await sendAs(t.mgr, "t1", { type: "send", text: "hi" }); // the open page's session: refused, it reconnects
    await sendAs(t.mgr, "t1", { type: "send", text: "hi" });
    await settle();
    expect(t.spawned).toHaveLength(1);
    expect(t.spawned[0]!.file).toBe(to);
    expect(t.spawned[0]!.args.includes("app-server")).toBe(to === "codex");
    t.mgr.killAll();
  });

  it("is told by the edit, so the open page reconnects before anything is typed", async () => { // @covers FR-01.86
    const dropStale = vi.fn();
    installChatRuntime({ isLive: () => false, endTask: () => undefined, dropStale });
    const row = { taskId: "t1", state: "draft", runtime: "claude", title: "t", cwd: "/x" };
    const app = new Hono();
    registerTasksPatch(app, { store: { get: () => row, patch: () => undefined, persist: async () => undefined } as never, ptyManager: { get: () => undefined } });
    const res = await app.request("/api/external/tasks/t1", { method: "PATCH", body: JSON.stringify({ runtime: "codex" }), headers: { "content-type": "application/json" } });
    expect(res.status).toBe(200);
    expect(dropStale).toHaveBeenCalledWith("t1");
  });
});

describe("a Codex draft while the setting is Codextender", () => {
  it("does not start native Codex, and is shown as a terminal", async () => { // @covers FR-01.86
    noteCodexMode("codextender");
    const t = draft("codex");
    await sendAs(t.mgr, "t1", { type: "send", text: "hi" });
    await settle();
    expect(t.spawned).toEqual([]);
    await expect(checkStart(t.h.deps, "t1", null)).rejects.toMatchObject({ code: "codex_task" });
    expect(taskShownAsChat("chat", t.h.tasks.get("t1"))).toBe(false);
    expect(withLiveSession(t.h.tasks.get("t1")!, { get: () => undefined }).codexIntegrationMode).toBe("codextender");
  });

  it("keeps a task that has a Codex thread native, and needs no Claude trust for a light one", () => { // @covers FR-01.86
    noteCodexMode("codextender");
    expect(taskShownAsChat("chat", { runtime: "codex", threadId: "thr-1" } as never)).toBe(true);
    noteCodexMode("light");
    const h = harness({ runtime: "codex" });
    h.state.trusted = false;
    expect(upgradeRefusal(h.deps, "t1")).toBeNull();
  });
});

describe("a file change card", () => {
  it("shows what is written, and what an edit changes", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "a.txt", kind: { type: "add" }, diff: "secret line\r\n" }, { path: "b.txt", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-old\n+new" }] }) });
    await t.server.request("q1", CHANGE, { itemId: "f1" });
    expect(card(t).input.content).toBe("--- a.txt\nsecret line\n\n--- b.txt\n@@ -1 +1 @@\n-old\n+new");
  });

  it("ends the chat when the text of a change that waits for approval is swapped", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    const change = (diff: string) => [{ path: "a.txt", kind: { type: "add" }, diff }];
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: change("one") }) });
    await t.server.request("q1", CHANGE, { itemId: "f1" });
    await t.server.notify("item/fileChange/patchUpdated", { itemId: "f1", changes: change("two") });
    expect(t.session().isEnded).toBe(true);
  });

  it("marks a write root outside the project", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    const root = path.resolve(t.h.cwd, "..");
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "in.txt", kind: { type: "add" }, diff: "" }] }) });
    await t.server.request("q1", CHANGE, { itemId: "f1", grantRoot: root });
    expect(card(t).input.description).toBe(`Also allows writing anywhere under: ${root} (outside the project)`);
  });
});

describe("the task state of a Codex chat", () => {
  it("runs while a turn runs and rests when it ends", async () => { // @covers FR-01.86
    const t = setup();
    const states: boolean[] = [];
    t.h.deps.turnState = (_id, running) => void states.push(running);
    await t.running();
    expect(states.at(-1)).toBe(true);
    await t.server.notify("turn/completed", { turn: t.server.turn({ status: "completed" }) });
    expect(states.at(-1)).toBe(false);
  });

  it.each([["awaiting_external_start", true, "active"], ["active", false, "idle"], ["idle", true, "active"], ["done", true, "done"], ["draft", false, "draft"]] as const)("moves %s, running %s, to %s", async (from, running, to) => { // @covers FR-01.86
    const row = { state: from as string, runtime: "codex", codexIntegrationMode: undefined as string | undefined };
    await markTaskTurn({ get: () => row, patch: (_id: string, p: object) => void Object.assign(row, p), persist: async () => undefined } as never, "t1", running);
    expect(row.state).toBe(to);
    expect(row.codexIntegrationMode).toBe(from === "draft" ? undefined : "light");
  });
});

describe("the Codex chat's child", () => {
  it("carries the session id and lets Codex's shell inherit it, as the terminal launch does", async () => { // @covers FR-01.86
    const t = setup();
    await t.send("hello");
    const call = t.server.fake.calls[0]!;
    expect(call.argv).toEqual(["app-server", "-c", "shell_environment_policy.inherit=all"]);
    expect((call.opts.env as Record<string, string>).SHIPWRIGHT_SESSION_ID).toBe(t.h.tasks.get("t1")!.sessionUuid);
  });

  it("is passed over when a new default model is saved", async () => { // @covers FR-01.86
    const t = setup();
    t.h.deps.chatDefaults = async () => ({ mode: "acceptEdits", model: "opus" }) as never;
    t.mgr.attach("t1", () => undefined);
    await t.mgr.defaultModelSaved();
    expect(t.session().meta()).toMatchObject({ model: null, mode: null });
  });

  it("gets none of Claude's default model and mode in its meta", async () => { // @covers FR-01.86
    const t = setup();
    t.h.deps.chatDefaults = async () => ({ mode: "acceptEdits", model: "opus" }) as never;
    const detach = await t.mgr.attachWhenReady("t1", () => undefined);
    expect(detach.session.meta()).toMatchObject({ model: null, mode: null });
  });
});

describe("a refused chat start", () => {
  it.each(["a terminal of this server", "a stranded host terminal"])("leaves a task that runs in %s as it is", async (where) => { // @covers FR-01.86
    const t = setup();
    const turns: boolean[] = [];
    t.h.deps.turnState = (_id, running) => void turns.push(running);
    if (where === "a terminal of this server") t.h.pty.has.add("t1");
    else t.h.pty.preflight = async () => { throw new PtyStrandedError("t1"); };
    await t.send("hello");
    await settle();
    expect(t.server.fake.calls).toEqual([]);
    expect(turns).toEqual([]);
  });
});

describe("a runtime edit while the task's chat is live", () => {
  const patch = async (runtime: string) => {
    const row = { taskId: "t1", state: "draft", runtime: "codex", title: "t", cwd: "/x" };
    installChatRuntime({ isLive: () => true, endTask: () => undefined });
    const app = new Hono();
    registerTasksPatch(app, { store: { get: () => row, patch: (_id: string, p: object) => void Object.assign(row, p), persist: async () => undefined } as never, ptyManager: { get: () => undefined } });
    const res = await app.request("/api/external/tasks/t1", { method: "PATCH", body: JSON.stringify({ runtime }), headers: { "content-type": "application/json" } });
    return { status: res.status, body: (await res.json()) as { detail?: string }, row };
  };

  it("is refused with a sentence for the user", async () => { // @covers FR-01.86
    const r = await patch("claude");
    expect(r.status).toBe(409);
    expect(r.body.detail).toBe("This task's chat is running, so its runtime cannot change now. Switch the task to the terminal view to end the chat, then change it.");
    expect(r.row.runtime).toBe("codex");
  });

  it("lets an edit through that keeps the runtime", async () => { // @covers FR-01.86
    expect((await patch("codex")).status).toBe(200);
  });
});

describe("a file change card that cannot show everything", () => {
  const ask = async (change: object) => {
    const t = setup();
    await t.running();
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: [change] }) });
    await t.server.request("q1", CHANGE, { itemId: "f1" });
    return t;
  };

  it("says above the preview that the content is cut", async () => { // @covers FR-01.86
    const t = await ask({ path: "a.txt", kind: { type: "add" }, diff: "x".repeat(CHAT_LIMITS.toolResultBytes + 10) });
    expect(card(t).input.description).toBe("Not all of it is shown: the content is cut off.");
  });

  it("is declined when Codex gives no text for the change", async () => { // @covers FR-01.86
    const t = await ask({ path: "a.txt", kind: { type: "add" } });
    expect(card(t)).toBeUndefined();
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
  });
});

describe("the Launch route's Codex mode", () => {
  it("keeps an unstamped task with a thread native, as the chat does", () => { // @covers FR-01.86
    expect(resolveCodexIntegrationModeForLaunch({ runtime: "codex", threadId: "thr-1" } as never, "codextender")).toBe("light");
    expect(resolveCodexIntegrationModeForLaunch({ runtime: "codex" } as never, "codextender")).toBe("codextender");
  });
});
