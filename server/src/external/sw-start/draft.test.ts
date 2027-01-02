/* "Save to Backlog" of a 2.0 project: the draft is launched through `sw start` and gives way to the change. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import { createSwBoardStore } from "../../core/sw-board-store.js";
import { swTaskCards } from "../../core/sw-board.js";
import { swStartPreview } from "../../core/sw-start.js";
import { createSwStatusReader } from "../../core/sw-status-reader.js";
import { createSwStartRouter } from "./routes.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const answer = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
const change = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null };
const draft = {
  taskId: "t1", projectId: "p1", state: "draft", actionId: "new-iterate", title: "A button", description: "Blue one",
  runtime: "codex", autonomy: "autonomous", priority: "P1", domain: "ui", tags: ["a"], blockedBy: ["x"],
};

let dir: string;
beforeEach(() => (dir = mkdtempSync(path.join(os.tmpdir(), "sw-draft-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function setup(over: { start?: () => ReturnType<typeof answer>; row?: object; runError?: string } = {}) {
  const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
    if (command === "git") return answer("worktree /p/w\nbranch refs/heads/change/a-button\n");
    return args.includes("start") ? (over.start?.() ?? answer("{}")) : answer(JSON.stringify(change));
  });
  const remove = vi.fn(async () => {});
  const board = createSwBoardStore(dir);
  const statusReader = createSwStatusReader({ run: async () => JSON.stringify({ schema_version: 1, changes: [], capabilities: ["start-fix"] }) });
  const app = createSwStartRouter({ operatorGuard: (_c, next) => next(),
    getProjectById: () => project as never, spawn, statusReader, adder: { add: vi.fn() }, dataDir: dir, hasEntry: () => true, board,
    startRun: async () => ({ error: over.runError ?? null }),
    drafts: { get: () => ({ ...draft, ...over.row }) as never, remove },
  });
  const post = (body: unknown) => app.request("/api/external/projects/p1/sw-changes", { method: "POST", body: JSON.stringify(body) });
  return { app, post, spawn, remove, board };
}

describe("launching a 2.0 draft", () => {
  // @covers FR-01.01
  it("starts no claimed draft, with or without the holder's token", async () => {
    const claim = { claimToken: "invented-token", claimedBy: "invented-lead", claimedAt: new Date().toISOString() };
    for (const extra of [{}, { claimToken: "invented-token" }]) {
      const { post, spawn } = setup({ row: claim });
      const res = await post({ draftTaskId: "t1", ...extra });
      expect([res.status, await res.json()]).toEqual([409, { error: "This draft is claimed by invented-lead. It was not started." }]);
      expect(spawn).not.toHaveBeenCalled();
    }
  });

  // @covers FR-01.01
  it("refuses a saved draft whose board fields are over the limits", async () => {
    const { post, spawn } = setup({ row: { domain: "a".repeat(201) } });
    const res = await post({ draftTaskId: "t1" });
    expect([res.status, await res.json()]).toEqual([400, { error: "The area is too long: at most 200 characters." }]);
    expect(spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it.each([
    [{ domain: "a".repeat(201) }, "The area is too long: at most 200 characters."],
    [{ tags: ["a".repeat(101)] }, "A tag is too long: at most 100 characters."],
    [{ tags: Array.from({ length: 33 }, (_, i) => `t${i}`) }, "Too many tags: at most 32."],
    [{ blockedBy: Array.from({ length: 33 }, (_, i) => `t${i}`) }, 'Too many "blocked by" entries: at most 32.'],
  ])("refuses board fields over the limits before anything runs", async (board, error) => {
    const { post, spawn } = setup();
    const res = await post({ title: "A button", description: "", client: "codex", mode: "guided", board });
    expect([res.status, await res.json()]).toEqual([400, { error }]);
    expect(spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("starts what is saved, keeps its board fields under the change and deletes the draft", async () => {
    const { post, spawn, remove, board } = setup();
    const res = await post({ draftTaskId: "t1", title: "ignored", board: { priority: "P3" } });
    expect(res.status).toBe(201);
    const start = spawn.mock.calls.find(([, args]) => args.includes("start"))![1];
    expect(start).toEqual(["-m", "sw", "--mode", "autonomous", "--client", "codex", "start", "a-button", "--", "A button\n\nBlue one"]);
    expect(remove).toHaveBeenCalledWith("t1");
    expect(board.load("/p")).toEqual({ "a-button": { priority: "P1", domain: "ui", tags: ["a"], blockedBy: ["x"] } });
    const cards = swTaskCards(project, { status: { schema_version: 1, changes: [change] } as never, error: null }, board);
    expect(cards[0]).toMatchObject({ priority: "P1", domain: "ui", tags: ["a"], blockedBy: ["x"] });
  });

  // @covers FR-01.01
  it.each(["in_progress", "backlog", "done"] as const)("puts the change's card where the user had moved the draft (%s)", async (column) => {
    const { post, board } = setup({ row: { boardColumn: column } });
    expect((await post({ draftTaskId: "t1" })).status).toBe(201);
    expect(board.columns("/p")).toEqual({ "a-button": { column, delivered: false } });
  });

  // @covers FR-01.01
  it.each([
    ["an untouched draft", { draftTaskId: "t1" }],
    ["a direct start", { title: "A button", client: "claude", mode: "guided" }],
  ])("forgets the column an earlier change of that id had, for %s", async (_name, body) => {
    const { post, board } = setup();
    await board.saveColumn("/p", "a-button", { column: "done", delivered: true });
    await board.saveColumn("/p", "other", { column: "backlog", delivered: false });
    expect((await post(body)).status).toBe(201);
    expect(board.columns("/p")).toEqual({ other: { column: "backlog", delivered: false } });
  });

  // @covers FR-01.01
  it("keeps the column when sw refuses the start", async () => {
    const { post, board } = setup({ start: () => answer('{"step":"stop","reason":"The change exists already"}', 2) });
    await board.saveColumn("/p", "a-button", { column: "done", delivered: false });
    expect((await post({ draftTaskId: "t1" })).status).toBe(409);
    expect(board.columns("/p")).toEqual({ "a-button": { column: "done", delivered: false } });
  });

  // @covers FR-01.01
  it("starts a draft saved as a bug fix with --fix", async () => {
    const { post, spawn } = setup({ row: { swFix: true } });
    expect((await post({ draftTaskId: "t1" })).status).toBe(201);
    expect(spawn.mock.calls.find(([, args]) => args.includes("start"))![1]).toContain("--fix");
  });

  // @covers FR-01.01
  it("keeps the draft and writes nothing when sw refuses", async () => {
    const { post, remove, board } = setup({ start: () => answer('{"step":"stop","reason":"The change exists already"}', 2) });
    const res = await post({ draftTaskId: "t1" });
    expect([res.status, await res.json()]).toEqual([409, { error: "The change exists already" }]);
    expect(remove).not.toHaveBeenCalled();
    expect(board.load("/p")).toEqual({});
  });

  // @covers FR-01.01
  it("replaces the draft when the change exists although its run stopped", async () => {
    const { post, remove } = setup({ runError: "no model" });
    const res = await post({ draftTaskId: "t1" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ changeId: "a-button", taskId: "sw:p1:a-button" });
    expect(remove).toHaveBeenCalled();
  });

  // @covers FR-01.01
  it.each([{ projectId: "other" }, { state: "active" }, { actionId: "new-plain" }, { launchedAt: "2026-01-01" }])(
    "starts nothing for a task that is not a draft of this project (%j)",
    async (row) => {
      const { post, spawn } = setup({ row });
      expect((await post({ draftTaskId: "t1" })).status).toBe(404);
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  // @covers FR-01.01
  it("keeps the board fields of a direct start", async () => {
    const { post, board } = setup();
    await post({ title: "A button", client: "claude", mode: "guided", board: { priority: "P0", complexityHint: "large", tags: [] } });
    expect(board.load("/p")).toEqual({ "a-button": { priority: "P0" } });
  });
});

describe("the command preview", () => {
  // @covers FR-01.01
  it("is made of the arguments the start is run with, and runs nothing", async () => {
    const { app, spawn } = setup();
    const res = await app.request("/api/external/projects/p1/sw-changes/preview", {
      method: "POST",
      body: JSON.stringify({ title: "A button", description: 'say "hi"', client: "codex", mode: "autonomous" }),
    });
    expect(await res.json()).toEqual({ command: 'python -m sw --mode autonomous --client codex start a-button -- "A button\\n\\nsay \\"hi\\""' });
    expect(swStartPreview({})).toBe('python -m sw --mode guided --client claude start <id> -- "<title>"');
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe("the board store", () => {
  // @covers FR-01.01
  it("drops what was kept for a project", async () => {
    const board = createSwBoardStore(dir);
    await Promise.all([board.save("/p", "a", { priority: "P1" }), board.save("/p", "b", { domain: "ui" })]);
    expect(Object.keys(board.load("/p"))).toEqual(["a", "b"]);
    await board.remove("/p");
    expect(board.load("/p")).toEqual({});
  });
});
