/* "Re-open" of a delivered 2.0 change: where it is offered, and the start that refers to the earlier change. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSwStartRouter } from "../external/sw-start/routes.js";
import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import { createSwBoardStore } from "./sw-board-store.js";
import { swTaskCards } from "./sw-board.js";
import { swCurrentTask } from "./sw-current-task.js";
import { applySwDraftFields } from "./sw-draft.js";
import { swStartPreview } from "./sw-start.js";
import { createSwStatusReader } from "./sw-status-reader.js";
import { change } from "./sw-status.fixtures.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const delivery = { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc1234def" };
const row = (id: string, over: object = {}) => ({ ...change(id), title: `Name of ${id}`, ...over }) as never;
const cardsOf = (...changes: never[]) => swTaskCards(project, { status: { schema_version: 1, changes }, error: null }) as Array<Record<string, unknown>>;

describe("where a change card offers Re-open", () => {
  // @covers FR-01.01
  it("offers it for a delivered change only, and only where the entries carry `reopens`", () => {
    const [shipped, open] = cardsOf(row("shipped", { delivery, reopens: null }), row("open", { reopens: null }));
    expect(shipped.swReopen).toBe(true);
    expect(open.swReopen).toBeUndefined();
    const [older] = cardsOf(row("shipped", { delivery }));
    expect(older.swReopen).toBeUndefined();
  });

  // @covers FR-01.01
  it("names the earlier change by its title, else by its id, also on the task page", () => {
    const [, again] = cardsOf(row("first", { delivery, reopens: null }), row("again", { reopens: "first" }));
    expect(again).toMatchObject({ swReopens: "first", swReopensTitle: "Name of first" });
    const [unlisted] = cardsOf(row("again", { reopens: "gone" }));
    expect(unlisted).toMatchObject({ swReopens: "gone" });
    expect(unlisted.swReopensTitle).toBeUndefined();
    // The page reads the one change, which cannot name the other one.
    const page = swCurrentTask({ project: project as never, task: again as never }, { change: row("again", { reopens: "first" }), error: null });
    expect(page).toMatchObject({ swReopens: "first", swReopensTitle: "Name of first" });
  });
});

const answer = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
const one = { ...change("again"), schema_version: 1, reopens: "first" };

describe("starting a change that re-opens another", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(path.join(os.tmpdir(), "sw-reopen-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function setup(over: { entries?: object[]; start?: () => ReturnType<typeof answer>; draft?: object } = {}) {
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
      if (command === "git") return answer("worktree /p/w\nbranch refs/heads/change/again\n");
      return args.includes("start") ? (over.start?.() ?? answer("{}")) : answer(JSON.stringify(one));
    });
    const entries = over.entries ?? [{ ...change("first", { delivery }), reopens: null }];
    const app = createSwStartRouter({
      operatorGuard: (_c, next) => next(), getProjectById: () => project as never, spawn,
      statusReader: createSwStatusReader({ run: async () => JSON.stringify({ schema_version: 1, changes: entries }) }),
      adder: { add: vi.fn() }, dataDir: dir, hasEntry: () => true, board: createSwBoardStore(dir),
      startRun: async () => ({ error: null }),
      drafts: { get: () => over.draft as never, remove: async () => {} },
    });
    const post = (body: object) => app.request("/api/external/projects/p1/sw-changes", {
      method: "POST",
      body: JSON.stringify({ title: "Again", client: "codex", mode: "guided", ...body }),
    });
    const started = () => spawn.mock.calls.filter(([, args]) => args.includes("start")).map(([, args]) => args);
    return { post, spawn, started };
  }

  // @covers FR-01.01
  it("passes --reopens to sw start", async () => {
    const { post, started } = setup();
    expect((await post({ reopens: "first" })).status).toBe(201);
    expect(started()).toEqual([["-m", "sw", "--mode", "guided", "--client", "codex", "start", "--reopens", "first", "again", "--", "Again"]]);
  });

  // @covers FR-01.01
  it("runs nothing for an id that is none", async () => {
    for (const reopens of ["--fix", "a b", "../x", 7, "a".repeat(201)]) {
      const { post, spawn } = setup();
      const res = await post({ reopens });
      expect([res.status, await res.json()]).toEqual([400, { error: "The change to re-open is not valid." }]);
      expect(spawn).not.toHaveBeenCalled();
    }
  });

  // @covers FR-01.01
  it("starts nothing on a core whose status does not carry `reopens`", async () => {
    const { post, started } = setup({ entries: [change("first", { delivery })] });
    const res = await post({ reopens: "first" });
    expect([res.status, await res.json()]).toEqual([409, { error: "Nothing was started: Shipwright 2.0 of this project does not support re-opening a change." }]);
    expect(started()).toEqual([]);
  });

  // @covers FR-01.01
  it("answers the refusal of sw with its reason, and starts no run", async () => {
    const reason = "Change first was not found among the project's delivered changes";
    const { post, spawn } = setup({ start: () => answer(JSON.stringify({ step: "stop", reason }), 2) });
    const res = await post({ reopens: "first" });
    expect([res.status, await res.json()]).toEqual([409, { error: reason }]);
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it("keeps the reference in a saved draft and sends it when the draft is launched", async () => {
    const task = { actionId: "new-iterate", state: "draft", title: "Again", description: "", runtime: "codex" } as never as Record<string, unknown>;
    applySwDraftFields(task as never, { autonomy: "guided", swReopens: "first" }, project);
    expect(task.swReopens).toBe("first");
    const { post, started } = setup({ draft: { ...task, taskId: "t1", projectId: "p1" } });
    expect((await post({ draftTaskId: "t1" })).status).toBe(201);
    expect(started()[0]).toContain("--reopens");
  });

  // @covers FR-01.01
  it("shows the option in the command preview", () => {
    expect(swStartPreview({ title: "Again", client: "codex", mode: "guided", reopens: "first" }))
      .toBe('python -m sw --mode guided --client codex start --reopens first again -- "Again"');
  });
});
