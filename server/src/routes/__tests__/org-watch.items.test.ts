/*
 * org-watch.items.test.ts - items cases of org-watch.test (split out to keep each file under 300 lines; pure move).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { registerAssistantItemsRoute } from "../org-approvals.js";
import { checkQuestion, type WatchedSessions } from "../org-watcher-items.js";
import { askEntry, assistantText, userEntry } from "../../external/assistant-answer/answer-route.test-fixtures.js";
import { AT, root, write } from "./org-watch.fixtures.js";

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
