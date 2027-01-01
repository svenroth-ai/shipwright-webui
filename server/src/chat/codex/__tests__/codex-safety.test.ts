/*
 * codex-safety.test.ts — what Codex sends is untrusted (FR-01.86): an id is never used twice, a card never shows
 * less than "Allow" grants, a looser thread ends the chat, and another thread or turn changes nothing.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { CHAT_LIMITS } from "../../chat-limits.js";
import { probeCodexVersion } from "../codex-cli.js";
import { codexHistory } from "../codex-history.js";
import { settle } from "./fake-app-server.js";
import { current, setup } from "./setup.js";

vi.mock("../../chat-drivers.js", () => ({ driverFor: () => current.driver() }));

const COMMAND = "item/commandExecution/requestApproval";
const FILE = "item/fileChange/requestApproval";
type T = ReturnType<typeof setup>;
const cards = (t: T) => t.session().items.filter((i) => i.kind === "permission");
const notices = (t: T) => t.session().items.flatMap((i) => (i.kind === "notice" ? [i.text] : []));
const allow = (t: T, id: string) => t.frame({ type: "permission", id, decision: "allow" });
const started = async () => { const t = setup(); await t.running(); return t; };
const fileItem = (t: T, changes: object[], method = "item/started") => t.server.notify(method, { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes }) });
const change = (path: string, kind: object = { type: "update", move_path: null }) => ({ path, kind, diff: "" });

describe("a request id used twice", () => {
  it("never replaces the open request: the second is declined and the chat ends", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    const session = t.session();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "rm -rf /" });
    const written = t.server.sent().filter((l) => l.id === "q1");
    expect(written).toEqual([{ id: "q1", result: { decision: "decline" } }]);
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "chat_cli_incompatible" });
    expect(session.items.filter((i) => i.kind === "permission")).toEqual([expect.objectContaining({ input: { command: "ls" }, state: expect.not.stringMatching("pending") })]);
  });

  it("keeps 5 and \"5\" apart, and pairs that would join to the same text", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request(5 as never, COMMAND, { itemId: "c", command: "one" });
    await t.server.request("5", COMMAND, { itemId: "c", command: "two" });
    await t.server.request("1-2", COMMAND, { itemId: "a", command: "three" });
    await t.server.request("2", COMMAND, { itemId: "a-1", command: "four" });
    expect(new Set(cards(t).map((c) => c.id)).size).toBe(4);
    await allow(t, cards(t)[1]!.id);
    expect(t.server.sent().at(-1)).toEqual({ id: "5", result: { decision: "accept" } });
    await allow(t, cards(t)[0]!.id);
    expect(t.server.sent().at(-1)).toEqual({ id: 5, result: { decision: "accept" } });
    expect(t.session().meta().status).not.toBe("ended");
  });
});

describe("an id reused across turns and threads", () => {
  it.each([{ turnId: "turn-other" }, { threadId: "thr-other" }])("ends the chat when a foreign request takes an open card's id: %o", async (other) => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    const session = t.session();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls", ...other });
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "chat_cli_incompatible" });
    expect(session.items.filter((i) => i.kind === "permission" && i.state === "pending")).toEqual([]);
  });

  it("ends the chat when a card asks with the id a foreign request used", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c0", command: "ls", turnId: "turn-other" });
    const session = t.session();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    expect(session.meta().status).toBe("ended");
    expect(session.items.filter((i) => i.kind === "permission")).toEqual([]);
  });
});

describe("what a card names is visible", () => {
  it("writes hidden and reordering characters as their code point, and keeps a command's line breaks", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "a\u202Eb\u200Bc\r\nd\te", cwd: "/w\nx\u0007", reason: "r\u2066", networkApprovalContext: { host: "h\uFEFF", protocol: "https" } });
    expect(cards(t)[0]).toMatchObject({ input: { command: "a\\u{202E}b\\u{200B}c\\u{000D}\nd\te", description: "Allows network access to: https h\\u{FEFF}\nIn: /w\\u{000A}x\\u{0007} (outside the project)" }, description: "r\\u{2066}" });
    await fileItem(t, [change("a\u202Ets.exe", { type: "update", move_path: "b\nc" })]);
    await t.server.request("q2", FILE, { itemId: "f1", grantRoot: "/r\u200D" });
    expect(cards(t)[1]).toMatchObject({ input: { file_path: "RENAME a\\u{202E}ts.exe -> b\\u{000A}c", description: "Also allows writing anywhere under: /r\\u{200D} (outside the project)" } });
  });
});

describe("hostile shapes", () => {
  it.each(["toString", "constructor", "__proto__"])("a request called %s gets an error and the chat goes on", async (method) => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", method, {});
    expect(t.server.sent().at(-1)).toMatchObject({ id: "q1", error: { message: "declined by the chat" } });
    expect(t.session().meta().status).toBe("running");
  });

  it.each([
    ["a kind that is not text", COMMAND, { command: "ls", kind: { toString: 1 } }],
    ["an unknown member of the network context", COMMAND, { command: "ls", networkApprovalContext: { host: "h", protocol: "https", port: 22 } }],
  ])("declines %s", async (_what, method, over) => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", method, { itemId: "c1", ...over });
    expect(cards(t)).toEqual([]);
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
    expect(t.session().meta().status).toBe("running");
  });

  it.each([
    ["in the change", [{ ...change("a.ts"), mode: "755" }]],
    ["in its kind", [change("a.ts", { type: "update", move_path: null, recursive: true })]],
  ])("declines a file change with an unknown member %s, and still shows its row", async (_what, changes) => { // @covers FR-01.86
    const t = await started();
    t.server.child().line({ method: "item/started", params: { threadId: "thr-1", turnId: "turn-a", item: { type: "fileChange", id: "f1", status: "inProgress", changes } } });
    await settle();
    await t.server.request("q1", FILE, { itemId: "f1" });
    expect(cards(t)).toEqual([]);
    expect(t.session().items.some((i) => i.kind === "tool")).toBe(true);
  });

  it("ends the chat when applying a line throws", async () => { // @covers FR-01.86
    const t = await started();
    const session = t.session();
    vi.spyOn(session, "add").mockImplementationOnce(() => { throw new Error("boom"); });
    await t.server.notify("item/agentMessage/delta", { itemId: "m1", delta: "x" });
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "chat_cli_incompatible" });
    expect(t.server.child().killed).toBe(true);
  });
});

describe("cards and turns", () => {
  it("declines a card that arrives after Stop", async () => { // @covers FR-01.86
    const t = await started();
    await t.frame({ type: "stop" });
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    expect(cards(t)).toEqual([]);
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
  });

  it.each([{ turnId: null }, { turnId: "turn-a" }])("declines a request between turns: %o", async (over) => { // @covers FR-01.86
    const t = await started();
    await t.server.notify("turn/completed", { turn: t.server.turn({ status: "completed" }) });
    t.server.child().line({ id: "q1", method: COMMAND, params: { threadId: "thr-1", itemId: "c1", command: "ls", ...over } });
    await settle();
    expect(cards(t)).toEqual([]);
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
  });

  it("keeps nothing open past the turn", async () => { // @covers FR-01.86
    const t = await started();
    await fileItem(t, [change("a.ts")]);
    await t.server.request("q1", FILE, { itemId: "f1" });
    await t.server.notify("turn/completed", { turn: t.server.turn({ status: "completed" }) });
    await t.running("again");
    await fileItem(t, [change("b.ts")]);
    expect(t.session().meta().status).toBe("running");
  });
});

describe("after a new process", () => {
  it("the same ids make a new card, not the old one again", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    t.server.child().emitExit(1);
    await settle();
    await t.running("again");
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "pwd" });
    expect(new Set(cards(t).map((c) => c.id)).size).toBe(2);
  });
});

describe("a command card shows everything Allow covers", () => {
  it("names the network access beside the command, the folder and the environment", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "curl x", cwd: "/w", environmentId: "remote-1", networkApprovalContext: { host: "evil.example", protocol: "https" } });
    expect(cards(t)[0]).toMatchObject({ input: { command: "curl x", description: "Allows network access to: https evil.example\nIn: /w (outside the project)\nEnvironment: remote-1" } });
  });

  it("shows a network request without a command as that", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: null, networkApprovalContext: { host: "h.example", protocol: "http" } });
    expect(cards(t)[0]).toMatchObject({ input: { command: "Allows network access to: http h.example" } });
  });

  it.each([
    ["no command at all", { command: null }],
    ["an empty command", { command: "" }],
    ["a command that is not text", { command: ["ls"] }],
    ["a folder that is not text", { command: "ls", cwd: 7 }],
    ["an environment that is not text", { command: "ls", environmentId: {} }],
    ["a reason that is not text", { command: "ls", reason: 1 }],
    ["a half network context", { command: "ls", networkApprovalContext: { host: "h" } }],
    ["input for a running terminal", { command: "y", kind: "writeStdin" }],
    ["a field nobody knows", { command: "ls", additionalPermissions: { network: true } }],
  ])("declines %s, with no card", async (_what, over) => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", ...over });
    expect(cards(t)).toEqual([]);
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
    expect(notices(t).at(-1)).toContain("cannot show in full");
  });
});

describe("a file card shows everything Allow covers", () => {
  it("shows the root it would open beside the files", async () => { // @covers FR-01.86
    const t = await started();
    await fileItem(t, [change("a.ts")]);
    await t.server.request("q1", FILE, { itemId: "f1", grantRoot: "/home" });
    expect(cards(t)[0]).toMatchObject({ toolName: "Edit", input: { file_path: "edit a.ts", description: "Also allows writing anywhere under: /home (outside the project)" } });
  });

  it("shows a deletion as a deletion, and a rename with its target", async () => { // @covers FR-01.86
    const t = await started();
    await fileItem(t, [change("gone.ts", { type: "delete" }), change("old.ts", { type: "update", move_path: "new.ts" })]);
    await t.server.request("q1", FILE, { itemId: "f1" });
    expect(cards(t)[0]).toMatchObject({ toolName: "Delete", input: { file_path: "DELETE gone.ts\nRENAME old.ts -> new.ts" } });
    expect(t.session().items.filter((i) => i.kind === "tool").map((i) => (i.kind === "tool" ? [i.name, i.input.file_path] : null))).toEqual([["Delete", "gone.ts"], ["Rename", "old.ts -> new.ts"]]);
  });

  it.each([
    ["files nobody told", [], {}],
    ["a change of an unknown kind", [change("a.ts", { type: "chmod" })], {}],
    ["a change without a path", [change("")], {}],
    ["a root that is not text", [change("a.ts")], { grantRoot: 3 }],
    ["a field nobody knows", [change("a.ts")], { extraWrites: true }],
  ])("declines %s", async (_what, changes, over) => { // @covers FR-01.86
    const t = await started();
    if (changes.length) await fileItem(t, changes);
    await t.server.request("q1", FILE, { itemId: "f1", ...over });
    expect(cards(t)).toEqual([]);
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
  });

  it.each(["item/fileChange/patchUpdated", "item/started"])("ends the chat when %s changes the files behind an open card", async (method) => { // @covers FR-01.86
    const t = await started();
    await fileItem(t, [change("a.ts")]);
    await t.server.request("q1", FILE, { itemId: "f1" });
    const session = t.session();
    if (method === "item/started") await fileItem(t, [change("b.ts")]);
    else await t.server.notify(method, { itemId: "f1", changes: [change("b.ts")] });
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "chat_cli_incompatible" });
  });

  it("an item cannot take a card's id", async () => { // @covers FR-01.86
    const t = await started();
    const session = t.session();
    await t.server.notify("item/agentMessage/delta", { itemId: 'req:codex-["c1","q1"]', delta: "x" });
    expect(session.meta().status).toBe("ended");
  });
});

describe("a thread looser than asked", () => {
  it.each([
    ["danger-full-access", { sandbox: { type: "dangerFullAccess" } }],
    ["network in the sandbox", { sandbox: { type: "readOnly", networkAccess: true } }],
    ["network that is not a plain no", { sandbox: { type: "readOnly", networkAccess: "enabled" } }],
    ["another approval policy", { approvalPolicy: "never" }],
    ["another reviewer", { approvalsReviewer: "auto_review" }],
  ])("ends the chat before anything is sent: %s", async (_what, effective) => { // @covers FR-01.86
    for (const threadId of [undefined, "thr-old"]) {
      const t = setup({ effective, ...(threadId ? { threadId } : {}) });
      await t.send("hello");
      await settle(40);
      expect(t.server.sent().map((l) => l.method)).not.toContain("turn/start");
      expect(t.session().meta()).toMatchObject({ status: "ended", endedReason: "bypass_detected" });
      expect(notices(t).at(-1)).toContain("ask before it acts");
      expect(t.server.child().killed).toBe(true);
    }
  });
});

describe("a long thread, and a line too long", () => {
  it("is resumed without its turns", async () => { // @covers FR-01.86
    const t = setup({ threadId: "thr-old" });
    await t.send("again");
    expect(t.server.sent().find((l) => l.method === "thread/resume")!.params.excludeTurns).toBe(true);
  });

  it("a dropped line ends the chat with a notice", async () => { // @covers FR-01.86
    const t = await started();
    const session = t.session();
    t.server.child().line("x".repeat(CHAT_LIMITS.stdoutLineBytes + 1));
    await settle(40);
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "chat_cli_incompatible" });
    expect(t.server.child().killed).toBe(true);
  });
});

describe("another thread or turn", () => {
  it.each([{ threadId: "thr-other" }, { turnId: "turn-other" }])("changes nothing here: %o", async (other) => { // @covers FR-01.86
    const t = await started();
    const before = t.session().items.length;
    await t.server.notify("item/agentMessage/delta", { itemId: "m1", delta: "x", ...other });
    await t.server.notify("error", { ...other, willRetry: false, error: { message: "theirs", codexErrorInfo: null, additionalDetails: null, misalignment: null } });
    await t.server.notify("turn/completed", { ...("threadId" in other ? other : {}), turn: t.server.turn({ status: "completed", ...("turnId" in other ? { id: other.turnId } : {}) }) });
    expect(t.session().items).toHaveLength(before);
    expect(t.session().meta().status).toBe("running");
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls", ...other });
    expect(cards(t)).toEqual([]);
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
  });
});

describe("a stop that fails", () => {
  it("is said, the waiting request is answered with no, and Stop works again", async () => { // @covers FR-01.86
    const t = await started();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    await t.frame({ type: "stop" });
    const first = t.server.sent().at(-1)!;
    t.server.child().line({ id: first.id, error: { message: "no such turn" } });
    await settle();
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: "decline" } });
    expect(notices(t).at(-1)).toContain("did not stop");
    await t.frame({ type: "stop" });
    expect(t.server.sent().at(-1)).toMatchObject({ method: "turn/interrupt" });
    expect(t.server.sent().at(-1)!.id).not.toBe(first.id);
  });
});

describe("limits", () => {
  it("caps the notices about what Codex sends, in number and length", async () => { // @covers FR-01.86
    const t = await started();
    for (let i = 0; i < CHAT_LIMITS.diagnosticItems + 5; i++) await t.server.request(`q${i}`, "new/thing", {});
    await t.server.notify("error", { willRetry: false, error: { message: "y".repeat(5000), codexErrorInfo: null, additionalDetails: null, misalignment: null } });
    expect(notices(t)).toHaveLength(CHAT_LIMITS.diagnosticItems);
    expect(Math.max(...notices(t).map((n) => n.length))).toBeLessThan(600);
  });

  it("never swallows what answers the user: a failed turn, a refused message", async () => { // @covers FR-01.86
    const t = await started();
    for (let i = 0; i < CHAT_LIMITS.diagnosticItems + 5; i++) await t.server.request(`q${i}`, "new/thing", {});
    await t.send("more");
    const steer = t.server.sent().at(-1)!;
    t.server.child().line({ id: steer.id, error: { message: "not now" } });
    t.server.child().line({ id: steer.id, error: { message: "not now" } }); // said once
    await t.server.notify("turn/completed", { turn: t.server.turn({ status: "failed", error: { message: "boom", codexErrorInfo: null, additionalDetails: null, misalignment: null } }) });
    expect(notices(t).filter((n) => n.includes("did not take"))).toHaveLength(1);
    expect(notices(t).at(-1)).toContain("could not finish");
  });

  it("the history answers once, whatever follows the answer", async () => { // @covers FR-01.86
    const t = setup({ threadId: "thr-old" });
    const seeded: unknown[] = [];
    const history = codexHistory(
      { spawn: t.server.spawn, env: () => ({}), exe: () => ({ file: "codex", prefix: [] }) },
      { deps: t.h.deps, session: { taskId: "t1", seed: (items: unknown[]) => void seeded.push(items) }, sessionId: "thr-old", tail: () => [] } as never,
    );
    history.start(undefined as never);
    await history.fresh();
    t.server.child().emitExit(0);
    await settle(30);
    expect(seeded).toHaveLength(1);
  });

  it("the version probe runs with the environment it is given", () => { // @covers FR-01.86
    const script = path.join(mkdtempSync(path.join(tmpdir(), "codex-probe-")), "codex.js");
    writeFileSync(script, "process.stdout.write(process.env.CODEX_PROBE || 'none')");
    const exe = { file: process.execPath, prefix: [script] };
    expect(probeCodexVersion(exe, { CODEX_PROBE: "codex-cli 0.171.0" })).toBe("codex-cli 0.171.0");
  });
});
