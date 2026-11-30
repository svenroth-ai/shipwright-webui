/*
 * external/tasks/__tests__/routes.create-cwd.test.ts —
 * iterate-2026-11-30-task-cwd-project-path.
 *
 * Regression: POST /api/external/tasks with no `cwd` used to fall back to
 * `process.cwd()` — the webui server's OWN directory (`server/` under
 * `npm run dev`) — even when the body named a project with a known path.
 * 25 API-created tasks were stored with cwd=<webui>/server; launching one
 * started Claude inside the webui repo and its SessionStart hooks wrote a
 * stray `server/.shipwright/` there.
 *
 * Contract now: a missing/blank `cwd` resolves to the named project's path;
 * when no project path can be resolved the request is refused with
 * `400 cwd_required` — never silently the server's own directory.
 */

import { describe, it, expect } from "vitest";
import { Hono } from "hono";

import { createTasksRouter } from "../routes.js";
import {
  SdkSessionsStore,
  type SdkSessionsStoreDeps,
} from "../../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../../core/session-watcher.js";
import type { ExternalRouteProjectView } from "../../_shared/helpers.js";

function inMemoryDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => {
      if (!files.has(p))
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return files.get(p)!;
    },
    writeFile: async (p, data) => {
      files.set(p, data);
      existing.add(p);
    },
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => {
      existing.add(p);
    },
    ensureFile: (p) => {
      if (!files.has(p)) files.set(p, "");
      existing.add(p);
    },
  };
}

const PROJECTS: Record<string, ExternalRouteProjectView> = {
  "proj-lead": { id: "proj-lead", name: "Leadwright", path: "/repos/leadwright" },
  "proj-nopath": { id: "proj-nopath", name: "No path", path: "" },
};

async function makeApp(): Promise<{ app: Hono; store: SdkSessionsStore }> {
  const store = new SdkSessionsStore("/store/sdk-sessions.json", inMemoryDeps());
  await store.load();
  const app = new Hono();
  app.route(
    "/",
    createTasksRouter({
      store,
      watcher: new SessionWatcher({ projectsDir: "/projects" }),
      ptyManager: { get: () => undefined },
      getKnownProjectIds: () => new Set(Object.keys(PROJECTS)),
      getProjectById: (id) => PROJECTS[id],
    }),
  );
  return { app, store };
}

async function post(app: Hono, body: unknown): Promise<Response> {
  return app.request("/api/external/tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/external/tasks — cwd resolution (iterate-2026-11-30-task-cwd-project-path)", () => {
  it("uses the project's path when cwd is omitted and projectId is known", async () => { // @covers FR-01.01
    const { app, store } = await makeApp();
    const res = await post(app, { title: "API task", projectId: "proj-lead" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { task: { taskId: string; cwd: string } };
    expect(body.task.cwd).toBe("/repos/leadwright");
    expect(store.get(body.task.taskId)?.cwd).toBe("/repos/leadwright");
  });

  it("uses the project's path when cwd is blank or quotes-only", async () => { // @covers FR-01.01
    const { app } = await makeApp();
    for (const cwd of ["", "   ", "\"\""]) {
      const res = await post(app, { title: "API task", projectId: "proj-lead", cwd });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { task: { cwd: string } };
      expect(body.task.cwd).toBe("/repos/leadwright");
    }
  });

  it("keeps an explicit cwd even when a project is named", async () => { // @covers FR-01.01
    const { app } = await makeApp();
    const res = await post(app, { title: "API task", projectId: "proj-lead", cwd: "/repos/leadwright/.worktrees/x" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { task: { cwd: string } };
    expect(body.task.cwd).toBe("/repos/leadwright/.worktrees/x");
  });

  it("refuses 400 cwd_required when neither cwd nor projectId is given", async () => { // @covers FR-01.01
    const { app, store } = await makeApp();
    const before = store.list().length;
    const res = await post(app, { title: "Orphan task" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("cwd_required");
    expect(store.list().length).toBe(before);
  });

  it("refuses 400 cwd_required when the project has no path", async () => { // @covers FR-01.01
    const { app } = await makeApp();
    const res = await post(app, { title: "API task", projectId: "proj-nopath" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("cwd_required");
  });

  it("keeps an explicit cwd when no project is named", async () => { // @covers FR-01.01
    const { app } = await makeApp();
    const res = await post(app, { title: "API task", cwd: "/somewhere/else" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { task: { cwd: string } }).task.cwd).toBe("/somewhere/else");
  });

  it("an idempotent phase-task repeat create without cwd still returns the existing task", async () => { // @covers FR-01.01
    const { app, store } = await makeApp();
    const phaseTaskId = "ptk-a1b2";
    const first = await post(app, { title: "phase", projectId: "proj-lead", phaseTaskId, runId: "run-a1b2c3d4" });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { task: { taskId: string } };
    const again = await post(app, { title: "phase", phaseTaskId, runId: "run-a1b2c3d4" });
    expect(again.status).toBe(200);
    const againBody = (await again.json()) as { task: { taskId: string }; reused?: boolean };
    expect(againBody.reused).toBe(true);
    expect(againBody.task.taskId).toBe(firstBody.task.taskId);
    expect(store.list().length).toBe(1);
  });

  it("the Unassigned pseudo-project needs an explicit cwd (it has no folder)", async () => { // @covers FR-01.01
    const { app } = await makeApp();
    const refused = await post(app, { title: "API task", projectId: "unassigned" });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe("cwd_required");
    const ok = await post(app, { title: "API task", projectId: "unassigned", cwd: "/x" });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { task: { cwd: string; projectId: string } };
    expect(body.task.cwd).toBe("/x");
    expect(body.task.cwd).not.toBe(process.cwd());
  });
});
