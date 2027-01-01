/*
 * codex-driver.test.ts — start, resume, send, stream, stop, reopen and refusals of a Codex chat (FR-01.86), on the
 * fake app-server.
 */
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ChatManager } from "../../chat-manager.js";
import { judgeCodexVersion, resolveCodex } from "../codex-cli.js";
import { settle } from "./fake-app-server.js";
import { current, setup } from "./setup.js";

vi.mock("../../chat-drivers.js", () => ({ driverFor: () => current.driver() }));

const methods = (lines: { method?: string }[]) => lines.map((l) => l.method);
const SAFE = { approvalPolicy: "untrusted", approvalsReviewer: "user" };

describe("starting a Codex chat", () => {
  it("shakes hands, starts a thread and only then sends, asking before it acts both times", async () => { // @covers FR-01.86
    const t = setup();
    expect(await t.send("hello")).toBeNull();
    const lines = t.server.sent();
    expect(methods(lines)).toEqual(["initialize", "initialized", "thread/start", "turn/start"]);
    expect(lines[2]!.params).toMatchObject({ ...SAFE, sandbox: "read-only", cwd: t.h.cwd });
    expect(lines[3]!.params).toMatchObject({ ...SAFE, sandboxPolicy: { type: "readOnly" }, threadId: "thr-1" });
    expect(t.h.tasks.get("t1")!.threadId).toBe("thr-1");
    expect(t.server.fake.calls[0]!.argv).toEqual(["app-server", "-c", "shell_environment_policy.inherit=all"]);
    expect(t.server.problems).toEqual([]);
  });

  it("resumes the stored thread, so the same id comes back", async () => { // @covers FR-01.86
    const t = setup({ threadId: "thr-old" });
    await settle();
    expect(await t.send("again")).toBeNull();
    const resume = t.server.sent().find((l) => l.method === "thread/resume")!;
    expect(resume.params).toMatchObject({ threadId: "thr-old", ...SAFE, sandbox: "read-only" });
    expect(t.h.tasks.get("t1")!.threadId).toBe("thr-old");
    expect(t.server.problems).toEqual([]);
  });

  it("says a thread another writer holds is open elsewhere", async () => { // @covers FR-01.86
    const t = setup({ threadId: "thr-old", refuse: "thread thr-old already has an active writer" });
    await settle();
    expect((await t.send("hi"))?.code).toBe("session_maybe_live_elsewhere");
    expect(t.server.child().killed).toBe(true);
  });
});

describe("the stream", () => {
  it("becomes the items a Claude chat shows, and the turn ends", async () => { // @covers FR-01.86
    const t = setup();
    await t.running("do it");
    const { server: s } = t;
    const clientId = s.sent().find((l) => l.method === "turn/start")!.params.clientUserMessageId;
    await s.notify("item/started", { item: s.item({ type: "userMessage", id: "i0", clientId, content: [] }) });
    await s.notify("item/reasoning/summaryTextDelta", { itemId: "r1", delta: "thinking " });
    await s.notify("item/agentMessage/delta", { itemId: "m1", delta: "Hel" });
    await s.notify("item/agentMessage/delta", { itemId: "m1", delta: "lo" });
    await s.notify("item/completed", { item: s.item({ type: "agentMessage", id: "m1", text: "Hello." }) });
    const command = { type: "commandExecution", id: "c1", command: "ls", cwd: "/w", commandActions: [] };
    await s.notify("item/started", { item: s.item({ ...command, status: "inProgress" }) });
    await s.notify("item/completed", { item: s.item({ ...command, status: "completed", exitCode: 1, aggregatedOutput: "boom" }) });
    await s.notify("item/completed", { item: s.item({ type: "fileChange", id: "f1", status: "completed", changes: [{ path: "a.ts", kind: { type: "add" }, diff: "+x" }] }) });
    await s.notify("turn/completed", { turn: s.turn({ status: "completed" }) });
    const items = t.session().items;
    expect(items.map((i) => i.kind)).toEqual(["user", "thinking", "assistant_text", "tool", "tool"]);
    expect(items[2]).toMatchObject({ text: "Hello.", done: true });
    expect(items[3]).toMatchObject({ name: "Bash", input: { command: "ls" }, status: "error", result: "boom" });
    expect(items[4]).toMatchObject({ name: "Write", input: { file_path: "a.ts" }, status: "done", result: "+x" });
    expect(t.session().meta().status).toBe("idle");
    expect(s.problems).toEqual([]);
  });

  it("steers a message sent while a turn runs, and stops the turn", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.send("more");
    expect(t.server.sent().at(-1)).toMatchObject({ method: "turn/steer", params: { expectedTurnId: "turn-a", threadId: "thr-1" } });
    expect(await t.frame({ type: "stop" })).toBeNull();
    expect(t.server.sent().at(-1)).toMatchObject({ method: "turn/interrupt", params: { turnId: "turn-a", threadId: "thr-1" } });
    await t.server.notify("turn/completed", { turn: t.server.turn({ status: "interrupted" }) });
    expect(t.session().meta().status).toBe("idle");
    expect(t.server.problems).toEqual([]);
  });

  it("says why a turn failed, or was not taken", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.notify("turn/completed", { turn: t.server.turn({ status: "failed", error: { message: "not logged in", codexErrorInfo: null, additionalDetails: null, misalignment: null } }) });
    expect(t.session().items.at(-1)).toMatchObject({ kind: "notice", level: "error", text: expect.stringContaining("not logged in") });
    await t.send("again");
    t.server.child().line({ id: t.server.sent().at(-1)!.id, error: { message: "no quota" } });
    await settle();
    expect(t.session().items.at(-1)).toMatchObject({ kind: "notice", text: expect.stringContaining("no quota") });
    expect(t.session().meta().status).toBe("idle");
  });
});

describe("an answer that breaks the contract", () => {
  it.each(["not json", JSON.stringify({ method: "turn/started", params: {} }), JSON.stringify({ method: "item/started", params: { item: {} } })])("ends the chat with a notice: %s", async (bad) => { // @covers FR-01.86
    const t = setup();
    await t.running();
    const session = t.session();
    t.server.child().line(bad);
    await settle();
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "chat_cli_incompatible" });
    expect(session.items.at(-1)).toMatchObject({ kind: "notice", level: "error", text: expect.stringContaining("does not understand") });
    expect(t.server.child().killed).toBe(true);
  });
});

describe("reopening", () => {
  it("reads the stored thread with a short-lived process and shows it", async () => { // @covers FR-01.86
    const first = setup();
    const item = (over: object) => first.server.item(over as never);
    const turns = [first.server.turn({ status: "completed", items: [item({ type: "userMessage", id: "u1", clientId: null, content: [{ type: "text", text: "earlier", text_elements: [] }] }), item({ type: "agentMessage", id: "a1", text: "answer" })] })];
    const t = setup({ threadId: "thr-old", turns });
    new ChatManager(t.h.deps);
    t.mgr.attach("t1", () => undefined);
    await settle(60);
    expect(t.session().items.map((i) => (i.kind === "user" || i.kind === "assistant_text" ? i.text : i.kind))).toEqual(["earlier", "answer"]);
    expect(t.server.sent().map((l) => l.method)).toEqual(["initialize", "initialized", "thread/read"]);
    expect(t.server.child().killed).toBe(true);
    expect(t.server.problems).toEqual([]);
  });
});

describe("a stored thread that cannot be read", () => {
  it("says so instead of showing an empty conversation, and leaves no process", async () => { // @covers FR-01.86
    const t = setup({ threadId: "thr-old", refuse: "no rollout found", turns: undefined });
    t.mgr.attach("t1", () => undefined);
    await settle(60);
    expect(t.session().items).toEqual([expect.objectContaining({ kind: "notice", level: "warn", text: expect.stringContaining("could not be read") })]);
    expect(t.server.child().killed).toBe(true);
  });
});

describe("a process that ends", () => {
  it("is named as Codex's", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    t.server.child().emitExit(1);
    await settle();
    expect(t.session().items.some((i) => i.kind === "notice" && i.text.startsWith("The Codex process ended"))).toBe(true);
  });
});

describe("the program", () => {
  it("is refused below 0.171, supported on it and unverified above", () => { // @covers FR-01.86
    expect(judgeCodexVersion("codex-cli 0.170.9").kind).toBe("unsupported");
    expect(judgeCodexVersion("garbage").kind).toBe("unsupported");
    expect(judgeCodexVersion("codex-cli 0.171.4").kind).toBe("ok");
    expect(judgeCodexVersion("codex-cli 0.172.0").kind).toBe("unverified");
    expect(judgeCodexVersion("codex-cli 1.0.0").kind).toBe("unverified");
  });

  it("an old one refuses the message, a newer one runs with the notice", async () => { // @covers FR-01.86
    expect((await setup({ version: "codex-cli 0.160.0" }).send("hi"))?.code).toBe("chat_cli_unsupported");
    const t = setup({ version: "codex-cli 0.180.0" });
    expect(await t.send("hi")).toBeNull();
    expect(t.session().items.some((i) => i.kind === "notice" && i.text.startsWith("Codex 0.180.0 has not been verified"))).toBe(true);
  });

  it("is found behind the npm shim on Windows", () => { // @covers FR-01.86
    const dir = "C:\\npm";
    const script = path.join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
    const has = new Set([path.join(dir, "codex.cmd"), script]);
    expect(resolveCodex({ PATH: dir }, "win32", (p) => has.has(p))).toEqual({ file: process.execPath, prefix: [script] });
    expect(resolveCodex({ PATH: dir }, "win32", () => false)).toBeNull();
  });
});
