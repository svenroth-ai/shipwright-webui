/*
 * org-watch.test.ts - the "Watched by" routes and a watcher's inbox item (assistant-sessions WU 12, AS-6, AS-19).
 * The CLI is WU B2's real client over a scripted spawn; every test writes into its own temp leadsRoot and temp
 * transcripts, never a real ~/.claude/leads. The Leadwright contract consumed is documented in org-watch.ts and
 * org-watcher-items.ts (origin/main d97a9577).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerAssistantItemsRoute } from "../org-approvals.js";
import { registerWatchReadRoute, registerWatchWriteRoute } from "../org-watch.js";
import { checkQuestion, isWatcherNotice, proposedAnswerOf, whyOf, type WatchedSessions } from "../org-watcher-items.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { askEntry, assistantText, userEntry } from "../../external/assistant-answer/answer-route.test-fixtures.js";

const AT = "2026-12-03T10:00:00Z";
const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Content writer", stage: "acts" }),
  sleeper: makeAssistant("sleeper", { name: "Sleeper", status: "inactive", stage: "watches" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "org-watch-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (extra: Record<string, unknown> = {}) => writeLeadwrightState(root, { ...leadwrightStateDoc(ASSISTANTS), ...extra });

const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

function writeApp(replies: Scripted[] = []) {
  const { spawn, calls } = scriptedSpawn(replies);
  const hono = new Hono();
  registerWatchWriteRoute(hono, {
    leadsRoot: root,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => undefined }),
    runOperatorCli: ((r, args, options) => runLeadwrightOperatorCli(r, args, { ...options, spawn: spawn as never, secretDeps })) as typeof runLeadwrightOperatorCli,
  });
  return { hono, calls };
}
const post = (hono: Hono, taskId: string, body: unknown, headers: Record<string, string> = BROWSER) =>
  hono.request(`/api/org/tasks/${taskId}/watch`, { method: "POST", headers, body: JSON.stringify(body) });

function readApp() {
  const hono = new Hono();
  registerWatchReadRoute(hono, { leadsRoot: root });
  return hono;
}
const get = (hono: Hono, taskId = "task-1") => hono.request(`/api/org/tasks/${taskId}/watch`, { headers: { "sec-fetch-site": "same-origin", origin: "http://localhost:5173" } });

describe("GET /api/org/tasks/:taskId/watch", () => {
  // @covers FR-01.71
  it("says who watches the task and lists the assistants that may be put on it (not archived), by name", async () => {
    write({ watchedBy: { "task-1": { assistant: "writer", setBy: "operator", at: AT } } });
    const res = await get(readApp());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      taskId: "task-1",
      assistantId: "writer",
      assistantName: "Content writer",
      stage: "acts",
      at: AT,
      candidates: [
        { id: "planner", name: "Content planner", stage: "proposes", status: "active" },
        { id: "writer", name: "Content writer", stage: "acts", status: "active" },
        { id: "sleeper", name: "Sleeper", stage: "watches", status: "inactive" },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    });
  });

  // @covers FR-01.71
  it("an unwatched task has no watcher; a watcher whose record is gone keeps its id", async () => {
    write();
    expect(await (await get(readApp())).json()).toMatchObject({ assistantId: null, assistantName: null, stage: null, at: null });
    write({ watchedBy: { "task-1": { assistant: "ghost", setBy: "operator", at: AT } } });
    expect(await (await get(readApp())).json()).toMatchObject({ assistantId: "ghost", assistantName: "ghost", stage: null });
  });

  // @covers FR-01.71
  it("no state file is 404 leadwright_absent; a damaged one is an error, never nobody watches", async () => {
    expect((await get(readApp())).status).toBe(404);
    write({ watchedBy: "broken" });
    expect((await get(readApp())).status).toBe(502);
  });

  // @covers FR-01.71
  it("refuses a cross-site read and an id that is not a record key", async () => {
    write();
    const cross = await readApp().request("/api/org/tasks/task-1/watch", { headers: { "sec-fetch-site": "cross-site" } });
    expect(cross.status).toBe(403);
    expect((await get(readApp(), "bad%20id")).status).toBe(400);
  });
});

describe("POST /api/org/tasks/:taskId/watch - `leadwright watch set|clear`", () => {
  const setReply = (over: Record<string, unknown> = {}) => ({ contractVersion: 2, ok: true, command: "watch set", taskId: "task-1", watch: { assistant: "writer", setBy: "operator", at: AT }, changed: true, ...over });
  const clearReply = (over: Record<string, unknown> = {}) => ({ contractVersion: 2, ok: true, command: "watch clear", taskId: "task-1", cleared: { assistant: "writer", setBy: "operator", at: AT }, ...over });

  // @covers FR-01.71
  it("set calls the CLI once with the secret on stdin only", async () => {
    write();
    const { hono, calls } = writeApp([contractReply(), { stdout: setReply(), code: 0 }]);
    const res = await post(hono, "task-1", { assistant: "writer" });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ taskId: "task-1", assistantId: "writer", changed: true });
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["watch", "set", "task-1", "--assistant", "writer", "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
    expect(JSON.stringify(calls[1].options.env)).not.toContain(SECRET);
    expect(text).not.toContain(SECRET);
  });

  // @covers FR-01.71
  it("clear (assistant null) calls watch clear", async () => {
    write();
    const { hono, calls } = writeApp([contractReply(), { stdout: clearReply(), code: 0 }]);
    const res = await post(hono, "task-1", { assistant: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ taskId: "task-1", assistantId: null, changed: true });
    expect(calls[1].args.slice(1)).toEqual(["watch", "clear", "task-1", "--stdin"]);
  });

  // @covers FR-01.71
  it("a Leadwright refusal comes back as its status, not as success", async () => {
    write();
    const refused = { ...refusal("not-found"), command: "watch set" };
    const { hono } = writeApp([contractReply(), { stdout: refused, code: 6 }]);
    const res = await post(hono, "task-1", { assistant: "writer" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_found" });
  });

  // @covers FR-01.71
  it("a reply that is not the asked change is 502 leadwright_reply_invalid with an unknown outcome", async () => {
    write();
    const { hono } = writeApp([contractReply(), { stdout: setReply({ taskId: "other" }), code: 0 }]);
    const res = await post(hono, "task-1", { assistant: "writer" });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  });

  // @covers FR-01.71
  it("a failed contract probe holds no key: no write was spawned, so a retry is not 409", async () => {
    write();
    // The probe prints nothing and exits 1 (a broken checkout); then a healthy retry.
    const { hono, calls } = writeApp([{ stdout: "", code: 1 }, contractReply(), { stdout: setReply(), code: 0 }]);
    expect((await post(hono, "task-1", { assistant: "writer" })).status).toBe(502);
    expect(calls).toHaveLength(1);
    expect((await post(hono, "task-1", { assistant: "writer" })).status).toBe(200);
  });

  // @covers FR-01.71
  it("is operator only: a cross-site POST, a bad assistant id and a bad task id never reach the CLI", async () => {
    write();
    const { hono, calls } = writeApp([]);
    expect((await post(hono, "task-1", { assistant: "writer" }, { ...BROWSER, "sec-fetch-site": "cross-site" })).status).toBeGreaterThanOrEqual(400);
    expect((await post(hono, "task-1", { assistant: "../x" })).status).toBe(400);
    expect((await post(hono, "task-1", { assistant: 5 })).status).toBe(400);
    expect((await post(hono, "bad%20id", { assistant: "writer" })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  // @covers FR-01.71
  it("set needs the browser's own Sec-Fetch-Site (it lets an assistant answer a session); clear does not", async () => {
    write();
    const noMeta = { "content-type": "application/json", origin: "http://localhost:5173", "user-agent": "test browser" };
    const { hono, calls } = writeApp([contractReply(), { stdout: clearReply(), code: 0 }]);
    expect((await post(hono, "task-1", { assistant: "writer" }, noMeta)).status).toBeGreaterThanOrEqual(400);
    expect(calls).toEqual([]);
    expect((await post(hono, "task-1", { assistant: null })).status).toBe(200);
  });

  // @covers FR-01.71
  it("without Leadwright (no state file) it is absent, and makes no CLI call", async () => {
    const { hono, calls } = writeApp([]);
    expect((await post(hono, "task-1", { assistant: "writer" })).status).toBe(404);
    expect(calls).toEqual([]);
  });

  // @covers FR-01.71
  it("a second change of the same task while the first runs is 409 decision_in_progress", async () => {
    write();
    const { hono } = writeApp([contractReply(), { stdout: setReply(), code: 0 }]);
    const [a, b] = await Promise.all([post(hono, "task-1", { assistant: "writer" }), post(hono, "task-1", { assistant: "writer" })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });
});

describe("a watcher_answer item in the assistant list", () => {
  const TURN = "turn-9";
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "org-watch-tr-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const transcript = (entries: unknown[]) => {
    const file = path.join(dir, "t.jsonl");
    writeFileSync(file, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    return file;
  };
  const sessions = (file: string | null, state = "active"): WatchedSessions => ({
    task: (id) => (id === "task-1" ? { state, sessionUuid: "uuid-1", title: "Weekly plan" } : undefined),
    transcriptPath: async () => file,
  });
  const watcherItem = (over: Record<string, unknown> = {}) => ({
    rev: 1,
    kind: "watcher_answer",
    assistant: "writer",
    ref: TURN,
    sessionTaskId: "task-1",
    at: AT,
    state: "open",
    reason: "a watcher in stage proposes asks to answer the watched session; proposed answer: Keep it.",
    ...over,
  });
  const WATCHES = { "task-1": { assistant: "writer", setBy: "operator", at: AT } };
  async function list(items: Record<string, unknown>, ws?: WatchedSessions, watchedBy: Record<string, unknown> = WATCHES) {
    write({ items, watchedBy });
    const hono = new Hono();
    registerAssistantItemsRoute(hono, { leadsRoot: root, watchedSessions: ws });
    const res = await hono.request("/api/org/assistant-items");
    expect(res.status).toBe(200);
    return (await res.json()).items as Array<Record<string, unknown>>;
  }

  // @covers FR-01.71
  it("an open question gives the proposal, the question text, the session title and the watcher's stage", async () => {
    const file = transcript([userEntry("u1"), askEntry(TURN, "tool-1", [{ question: "Keep the flag?", header: "Flag", multiSelect: false, options: [{ label: "Yes" }, { label: "No" }] }])]);
    const [row] = await list({ "item-w": watcherItem({ ref: "tool-1" }) }, sessions(file));
    expect(row.watcher).toEqual({ stage: "acts", form: "answer", proposedAnswer: "Keep it.", why: "a watcher in stage proposes asks to answer the watched session", question: "open", questionText: "Keep the flag?", sessionTitle: "Weekly plan", answerLength: null, answerSha256: null, fullAnswer: null });
  });

  // @covers FR-01.79
  it("a long answer shows its full kept text with length and hash, but only when the kept copy matches the recorded hash", async () => {
    const full = "A long proposed answer. ".repeat(40);
    const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
    const file = transcript([userEntry("u1"), askEntry(TURN, "tool-1", [{ question: "Keep?", header: "K", multiSelect: false, options: [{ label: "Yes" }, { label: "No" }] }])]);
    const kept = (answer: string) => {
      mkdirSync(path.join(root, "writer", "watcher-answers"), { recursive: true });
      writeFileSync(path.join(root, "writer", "watcher-answers", "item-w.json"), JSON.stringify({ taskId: "task-1", turnRef: "tool-1", answer }));
    };
    const item = watcherItem({ ref: "tool-1", answerLength: full.length, answerSha256: sha(full) });
    kept(full);
    let [row] = await list({ "item-w": item }, sessions(file));
    expect(row).toMatchObject({ rev: 1, decidedBy: null, consentText: null, watcher: { answerLength: full.length, answerSha256: sha(full), fullAnswer: full } });
    kept(full + "tampered");
    [row] = await list({ "item-w": item }, sessions(file));
    expect(row.watcher).toMatchObject({ answerLength: full.length, answerSha256: sha(full), fullAnswer: null });
  });

  // @covers FR-01.79
  it("the structured notice flag marks a notice even when the wording does not; a notice carries no kept text", async () => {
    const file = transcript([assistantText(TURN)]);
    const [row] = await list({ "item-w": watcherItem({ notice: true, reason: "something the wording check does not know" }) }, sessions(file));
    expect(row.watcher).toMatchObject({ form: "notice", fullAnswer: null });
  });

  // @covers FR-01.79
  it("an item the operator approved in the session stays in the list with his consent text; one decided in the Inbox leaves it", async () => {
    const file = transcript([assistantText(TURN)]);
    const rows = await list(
      {
        "item-s": watcherItem({ state: "approved", decidedBy: "operator-turn:t-4", consentText: "yes, send it", rev: 5 }),
        "item-i": watcherItem({ state: "approved", decidedBy: "you" }),
        "item-d": watcherItem({ state: "declined", decidedBy: "you" }),
      },
      sessions(file),
    );
    expect(rows.map((r) => r.itemId)).toEqual(["item-s"]);
    expect(rows[0]).toMatchObject({ rev: 5, decidedBy: "operator-turn:t-4", consentText: "yes, send it" });
  });

  // @covers FR-01.79
  it("an item decided in the session that Leadwright has finished (done or failed) leaves the list, and the list still loads", async () => {
    const file = transcript([assistantText(TURN)]);
    const rows = await list(
      {
        "item-x": watcherItem({ state: "executing", decidedBy: "operator-turn:t-4", consentText: "yes" }),
        "item-done": watcherItem({ state: "done", decidedBy: "operator-turn:t-5", consentText: "yes" }),
        "item-failed": watcherItem({ state: "failed", decidedBy: "operator-turn:t-6", consentText: "yes" }),
      },
      sessions(file),
    );
    expect(rows.map((r) => r.itemId)).toEqual(["item-x"]);
  });
  // @covers FR-01.71
  it("a question answered in the terminal (the transcript moved on) reads as gone, and so does a finished session; a task the store does not know stays unknown", async () => {
    const moved = transcript([assistantText(TURN), userEntry("u2", "answered in the terminal"), assistantText("turn-10", "Next")]);
    expect(((await list({ "item-w": watcherItem() }, sessions(moved)))[0].watcher as { question: string }).question).toBe("gone");
    expect(((await list({ "item-w": watcherItem() }, sessions(moved, "done")))[0].watcher as { question: string }).question).toBe("gone");
    // A task the store does not know is not proof of an answer: the buttons stay.
    expect(((await list({ "item-w": watcherItem({ sessionTaskId: "task-zz" }) }, sessions(moved)))[0].watcher as { question: string }).question).toBe("unknown");
  });

  // @covers FR-01.71
  it("an item of an assistant that is not the session's current watcher, or is inactive, has no stage (Approve cannot send)", async () => {
    const file = transcript([assistantText(TURN)]);
    const stageOf = async (item: Record<string, unknown>, watchedBy?: Record<string, unknown>) =>
      ((await list({ "item-w": item }, sessions(file), watchedBy))[0].watcher as { stage: string | null }).stage;
    expect(await stageOf(watcherItem())).toBe("acts");
    expect(await stageOf(watcherItem(), {})).toBeNull(); // watch cleared
    expect(await stageOf(watcherItem(), { "task-1": { assistant: "planner", setBy: "operator", at: AT } })).toBeNull(); // another assistant watches
    expect(await stageOf(watcherItem({ assistant: "sleeper" }), { "task-1": { assistant: "sleeper", setBy: "operator", at: AT } })).toBeNull(); // inactive
  });

  // @covers FR-01.71
  it("an unreadable transcript or no session store is unknown (the buttons stay), never gone", async () => {
    expect(((await list({ "item-w": watcherItem() }, sessions(path.join(dir, "missing.jsonl"))))[0].watcher as { question: string }).question).toBe("unknown");
    expect(((await list({ "item-w": watcherItem() }, undefined))[0].watcher as { question: string }).question).toBe("unknown");
    expect(((await list({ "item-w": watcherItem() }, sessions(null)))[0].watcher as { question: string }).question).toBe("unknown");
  });

  // @covers FR-01.71
  it("a notice reads as a notice with no proposed answer; its words stay Leadwright's", async () => {
    const reason = "not sent, the WebUI refused it: not_an_option; answer it in the terminal (approving this entry only closes it); the answer was: Green";
    const file = transcript([assistantText(TURN)]);
    const [row] = await list({ "item-w": watcherItem({ reason }) }, sessions(file));
    expect(row.watcher).toMatchObject({ form: "notice", proposedAnswer: null, why: reason, question: "open" });
  });

  // @covers FR-01.71
  it("fail closed: a truncated or unrecognised reason is a notice, never an answer Approve may send", async () => {
    const file = transcript([assistantText(TURN)]);
    for (const reason of ["not sent, the WebUI refused it: not_an_opt", "something Leadwright words differently next year"]) {
      const [row] = await list({ "item-w": watcherItem({ reason }) }, sessions(file));
      expect(row.watcher).toMatchObject({ form: "notice", proposedAnswer: null });
    }
  });

  // @covers FR-01.71
  it("other items carry watcher null, and at most WATCHED_SESSIONS_MAX sessions are read per request", async () => {
    const file = transcript([assistantText(TURN)]);
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 10; i++) many[`w-${i}`] = watcherItem({ at: `2026-12-03T10:00:0${i}Z` });
    many["o-1"] = { rev: 1, kind: "assistant_approval", assistant: "writer", ref: "x", at: AT, state: "open" };
    let reads = 0;
    const counting: WatchedSessions = { task: (id) => (id === "task-1" ? { state: "active", sessionUuid: "u", title: "T" } : undefined), transcriptPath: async () => (reads++, file) };
    const rows = await list(many, counting);
    expect(rows.find((r) => r.itemId === "o-1")?.watcher).toBeNull();
    expect(reads).toBe(8);
    expect(rows.filter((r) => (r.watcher as { question?: string } | null)?.question === "unknown")).toHaveLength(2);
  });

  // @covers FR-01.71
  it("the newest items are read first, so answered old items never use up the read cap", async () => {
    const file = transcript([assistantText(TURN)]);
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 10; i++) many[`w-${i}`] = watcherItem({ at: `2026-12-03T10:00:0${i}Z` });
    const rows = await list(many, { task: () => ({ state: "active", sessionUuid: "u", title: "T" }), transcriptPath: async () => file });
    const unknown = rows.filter((r) => (r.watcher as { question: string }).question === "unknown").map((r) => r.itemId);
    expect(unknown.sort()).toEqual(["w-0", "w-1"]); // the two oldest are the ones past the cap
  });

  // @covers FR-01.71
  it("a transcript that cannot be read never throws out of the list (checkQuestion is total)", async () => {
    const boom: WatchedSessions = { task: () => { throw new Error("store down"); }, transcriptPath: async () => null };
    expect((await checkQuestion(boom, "task-1", TURN)).question).toBe("unknown");
  });
});

describe("watcher reason wording", () => {
  // @covers FR-01.71
  it("recognises both notice forms by Leadwright's fixed wording; a failed send that may clear is still a proposal", () => {
    expect(isWatcherNotice("not sent, x; answer it in the terminal (approving this entry only closes it)")).toBe(true);
    expect(isWatcherNotice("the watched session waits on Bash (a permission prompt); a watcher never answers that: answer it in the terminal")).toBe(true);
    expect(isWatcherNotice("not sent: busy; proposed answer: Yes")).toBe(false);
    expect(isWatcherNotice(null)).toBe(false);
    // A proposal whose preview carries the marker is still a proposal (the preview is a model's text), and so is a failed send with a colon.
    expect(isWatcherNotice("a watcher in stage acts; proposed answer: ok (approving this entry only closes it)")).toBe(false);
    expect(isWatcherNotice("not sent: busy; proposed answer: x (approving this entry only closes it)")).toBe(false);
    expect(isWatcherNotice("not sent, busy; answer it in the terminal (approving this entry only closes it); the answer was: (approving this entry only closes it)")).toBe(true);
  });

  // @covers FR-01.71
  it("reads every reason template Leadwright origin/main d97a957 writes (daemon/watcher-send.ts, watcher-wakes.ts)", () => {
    const forms: Array<[string, boolean, string | null]> = [
      // itemFor: a proposes watcher, and a failed send that may clear
      ["a watcher in stage proposes asks to answer the watched session; proposed answer: Yes", false, "Yes"],
      ["not sent: the session is busy; proposed answer: Yes", false, "Yes"],
      // the brake form: comma, no notice marker, still a proposal
      ["not sent, the answer brake was hit: the watcher falls back to propose for this session; proposed answer: Yes", false, "Yes"],
      // openNoticeItem, with and without the kept answer
      ["not sent, the session moved on; answer it in the terminal (approving this entry only closes it)", true, null],
      ["not sent, the session moved on; answer it in the terminal (approving this entry only closes it); the answer was: Yes", true, null],
      // watcher-wakes: a permission prompt or a running tool
      ["the watched session waits on the tool Bash (a permission prompt of the Claude Code command line, or a tool still running); a watcher never answers that: answer it in the terminal", true, null],
    ];
    for (const [reason, notice, answer] of forms) {
      expect(isWatcherNotice(reason), reason).toBe(notice);
      expect(notice ? null : proposedAnswerOf(reason), reason).toBe(answer);
      expect(whyOf(reason, notice), reason).not.toBeNull();
    }
  });

  // @covers FR-01.71
  it("takes the proposed answer after the FIRST mark (an answer may contain the mark itself), capped, and why before it", () => {
    expect(proposedAnswerOf("a; proposed answer: one; proposed answer: two")).toBe("one; proposed answer: two");
    expect(proposedAnswerOf("no answer here")).toBeNull();
    expect(proposedAnswerOf("x; proposed answer: " + "y".repeat(900))?.length).toBe(700);
    expect(whyOf("why it waits; proposed answer: Yes", false)).toBe("why it waits");
    expect(whyOf("notice text; proposed answer: kept", true)).toBe("notice text; proposed answer: kept");
    expect(whyOf(null, false)).toBeNull();
  });
});
