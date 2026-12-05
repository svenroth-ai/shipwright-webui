/*
 * org-watch.test.ts - the "Watched by" routes and a watcher's inbox item (assistant-sessions WU 12, AS-6, AS-19).
 * The CLI is WU B2's real client over a scripted spawn; every test writes into its own temp leadsRoot and temp
 * transcripts, never a real ~/.claude/leads. The Leadwright contract consumed is documented in org-watch.ts and
 * org-watcher-items.ts (origin/main d97a9577).
 */
import { describe, expect, it } from "vitest";
import { isWatcherNotice, proposedAnswerOf, whyOf } from "../org-watcher-items.js";
import { SECRET, contractReply, refusal } from "../../core/leadwright-cli-client.test-fixtures.js";
import { AT, write, BROWSER, writeApp, post, readApp, get } from "./org-watch.fixtures.js";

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
