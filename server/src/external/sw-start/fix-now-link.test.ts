/* "Fix now" through the routes: the start keeps the link and the task list shows it. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterAll, describe, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({ dir: "" }));
vi.mock("../../core/project-data-dir.js", async (load) => ({
  ...(await load<typeof import("../../core/project-data-dir.js")>()),
  centralDataRoot: () => data.dir,
}));

import type { SwSnapshot } from "../../core/sw-status-reader.js";
import { registerTasksListGet } from "../tasks/list-get.js";
import { createSwStartRouter } from "./routes.js";

const dir = mkdtempSync(path.join(tmpdir(), "sw-fixnow-"));
data.dir = dir;
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const project = { id: "p1", name: "two", path: dir, settings: { shipwrightVersion: "2.0" as const } };
const change = { id: "fix-it", intent: "Fix it", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null };
let snapshot: SwSnapshot;
const read = (open: string[], error: string | null = null): SwSnapshot => ({
  status: { schema_version: 1, changes: [change], open_findings: open.map((id) => ({ id })) },
  error,
});

describe("a change started from a finding", () => {
  // @covers FR-01.01
  it("is shown with it until a good read no longer lists the finding", async () => {
    const app = new Hono().route(
      "/",
      createSwStartRouter({ operatorGuard: (_c, next) => next(),
        getProjectById: () => project as never,
        spawn: async (command, args) => ({
          code: 0,
          stderr: "",
          stdout: command === "git" ? "worktree /p/w\nbranch refs/heads/change/fix-it\n" : args.includes("status") ? JSON.stringify({ schema_version: 1, ...change, steps: [], reviews: [] }) : "",
        }),
        startRun: async () => ({ error: null }),
        adder: { add: () => {} },
        dataDir: dir,
      }),
    );
    registerTasksListGet(app, { store: {}, watcher: {}, listProjects: () => [project], swReader: { read: () => snapshot } } as never);
    const linked = async (changes: "only" | "linked") => {
      const body = (await (await app.request(`/api/external/tasks?changes=${changes}`)).json()) as { tasks: Array<{ taskId: string; fixNowForTriageId?: string }> };
      return body.tasks.map((t) => [t.taskId, t.fixNowForTriageId ?? null]);
    };

    snapshot = read(["F-1"]);
    expect(await linked("linked")).toEqual([]);
    const started = await app.request("/api/external/projects/p1/sw-changes", {
      method: "POST",
      body: JSON.stringify({ title: "Fix it", client: "codex", mode: "guided", findingId: "F-1" }),
    });
    expect(started.status).toBe(201);
    expect(await linked("only")).toEqual([["sw:p1:fix-it", "F-1"]]);
    expect(await linked("linked")).toEqual([["sw:p1:fix-it", "F-1"]]);
    snapshot = read([], "boom");
    expect((await linked("only")).map((c) => c[1])).toContain("F-1");
    snapshot = read(["F-2"]);
    expect(await linked("linked")).toEqual([]);
    snapshot = read(["F-1"]);
    expect(await linked("linked")).toEqual([]);
  });
});
