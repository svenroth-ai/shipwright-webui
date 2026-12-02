/*
 * assistant-task-ownership.test.ts — the WebUI keeps the task fields
 * Leadwright writes for its assistants, and the ordinary launch never types
 * a command for an assistant's task (assistant-sessions WU 4A1).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { validateExternalTask } from "../../core/sdk-sessions-validate.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { buildSpawnEnv } from "../../terminal/spawn-env.js";
import { createExternalRoutes } from "../routes.js";

const BASE = {
  taskId: "task-1",
  sessionUuid: "3c9e3e11-4b53-424e-8062-f9f5a24f6b68",
  cwd: "/x",
  pluginDirs: [],
  state: "draft",
  title: "Demo",
  projectId: "proj-1",
  createdAt: "2026-12-01T09:00:00Z",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
};

describe("Leadwright's task fields survive a WebUI load", () => {
  // @covers FR-01.10
  it("keeps leadTaskKind, skillCheckSkill and skillCheckControl", () => {
    const task = validateExternalTask("task-1", { ...BASE, leadTaskKind: "skill-check", skillCheckSkill: "content-plan", skillCheckControl: true }, 4);
    expect(task).toMatchObject({ leadTaskKind: "skill-check", skillCheckSkill: "content-plan", skillCheckControl: true });
  });

  // @covers FR-01.10
  it("drops a malformed value per field, never the task", () => {
    const task = validateExternalTask("task-1", { ...BASE, leadTaskKind: "other", skillCheckSkill: "", skillCheckControl: "yes" }, 4);
    expect(task).not.toBeNull();
    expect(task).not.toHaveProperty("leadTaskKind");
    expect(task).not.toHaveProperty("skillCheckSkill");
    expect(task).not.toHaveProperty("skillCheckControl");
  });
});

describe("ordinary launch of an assistant's task", () => {
  let projectsDir: string;
  afterEach(() => rmSync(projectsDir, { recursive: true, force: true }));

  async function appWith(launchRefusal?: (t: { claimedBy?: string }) => string | null) {
    projectsDir = mkdtempSync(path.join(tmpdir(), "wu4a1-launch-"));
    const files = new Map<string, string>();
    const store = new SdkSessionsStore("/store/sdk-sessions.json", {
      readFile: async (p) => {
        const hit = files.get(p);
        if (hit === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return hit;
      },
      writeFile: async (p, data) => void files.set(p, data),
      existsSync: (p) => files.has(p),
      mkdirSync: () => {},
      ensureFile: () => {},
    });
    await store.load();
    const app = new Hono();
    const assistantStart = launchRefusal ? { router: new Hono() as never, livenessRouter: new Hono() as never, inboxNotices: () => [], launchRefusal } : undefined;
    app.route("/", createExternalRoutes({ store, watcher: new SessionWatcher({ projectsDir }), ptyManager: { get: () => undefined }, assistantStart }));
    const created = await app.request("/api/external/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "t", cwd: projectsDir }),
    });
    const { task } = (await created.json()) as { task: { taskId: string } };
    await store.persist(); // the row is on disk (and in the merge baseline) before a foreign claim is written
    const launch = () =>
      app.request(`/api/external/tasks/${task.taskId}/launch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun: true }),
      });
    const fork = () => app.request(`/api/external/tasks/${task.taskId}/fork`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    // A claim written to the task list by another process: on disk only, not in this server's memory.
    const claimOnDisk = (claimedBy: string) => {
      const file = "/store/sdk-sessions.json"; // not a temp file the atomic write left in the map
      const doc = JSON.parse(files.get(file) as string);
      doc.sessions[task.taskId].claimedBy = claimedBy;
      files.set(file, JSON.stringify(doc));
    };
    return { launch, fork, claimOnDisk };
  }

  // @covers FR-01.10
  it("a fork of an assistant's task is refused (WU 4A2): it would resume the session outside Leadwright's perimeter", async () => {
    const { fork } = await appWith(() => "assistant_task_uses_start_route");
    const res = await fork();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("assistant_task_uses_start_route");
  });

  // @covers FR-01.10
  it("a fork is refused for a claim that exists only on disk, with a message that names the reason", async () => {
    const { fork, claimOnDisk } = await appWith((t) => (t.claimedBy === "planner" ? "assistant_task_uses_start_route" : null));
    claimOnDisk("planner");
    const res = await fork();
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("assistant_task_uses_start_route");
    expect(body.message).toMatch(/assistant's task/);
  });

  // @covers FR-01.10
  it("is refused with 409: it starts only through its start route", async () => {
    const { launch } = await appWith(() => "assistant_task_uses_start_route");
    const res = await launch();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("assistant_task_uses_start_route");
  });

  // @covers FR-01.10
  it("a task that is not an assistant's launches as before", async () => {
    const { launch } = await appWith(() => null);
    expect((await launch()).status).toBe(200);
  });
});

describe("spawn env", () => {
  // @covers FR-01.10
  it("a caller value of undefined removes an inherited variable from the child", () => {
    const env = buildSpawnEnv({ SHIPWRIGHT_LEADS_ROUTE_SECRET: "s", KEEP: "k" }, { SHIPWRIGHT_LEADS_ROUTE_SECRET: undefined });
    expect(env).not.toHaveProperty("SHIPWRIGHT_LEADS_ROUTE_SECRET");
    expect(env.KEEP).toBe("k");
  });
});
