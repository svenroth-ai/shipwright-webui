/*
 * external/tasks/__tests__/routes.create-runtime.test.ts — Codex Light
 * §3.5/AC1: POST /api/external/tasks must read the RuntimeToggle's
 * `runtime` field from the request body and persist it on the created
 * task. Split out from routes.test.ts (which was already at the
 * 300-line guideline) — regression test for a spec-review finding: the
 * route previously parsed every other body field but silently dropped
 * `runtime`, so every task created through the normal UI (NewTaskModal /
 * NewIterateModal / NewPipelineModal, all of which send the toggle's
 * value) landed hard-pinned to "claude" no matter what the operator
 * picked.
 */

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { Hono } from "hono";

import { createTasksRouter } from "../routes.js";
import {
  SdkSessionsStore,
  type SdkSessionsStoreDeps,
} from "../../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../../core/session-watcher.js";
import { projectDataDir } from "../../../core/project-data-dir.js";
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

async function makeApp(project?: ExternalRouteProjectView): Promise<{ app: Hono; store: SdkSessionsStore }> {
  const store = new SdkSessionsStore("/store/sdk-sessions.json", inMemoryDeps());
  await store.load();
  const watcher = new SessionWatcher({ projectsDir: "/projects" });
  const app = new Hono();
  app.route(
    "/",
    createTasksRouter({
      store,
      watcher,
      ptyManager: { get: () => undefined },
      getKnownProjectIds: () => new Set(project ? [project.id] : []),
      getProjectById: (id) => project?.id === id ? project : undefined,
    }),
  );
  return { app, store };
}

async function createFromCatalog(actions: unknown[], actionId: string) {
  const path = await mkdtemp(join(tmpdir(), "task-runtime-catalog-"));
  const project = { path, id: "runtime-project", name: "Runtime project", shared: true };
  try {
    const dataDir = projectDataDir(project);
    await mkdir(dataDir, { recursive: true });
    await writeFile(join(dataDir, "actions.json"), JSON.stringify({ schemaVersion: 1, actions }));
    const { app, store } = await makeApp(project);
    const res = await app.request("/api/external/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Codex task", projectId: project.id, actionId, runtime: "codex", codexIntegrationMode: "light",
      }),
    });
    expect(res.status).toBe(200);
    const { task } = await res.json();
    return store.get(task.taskId);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}

const customAction = { id: "new-session", label: "New session", kind: "external_launch", command_template: "claude" };

// @covers FR-01.74/AC10
it("stores Codextender from the project preset rather than the request body", async () => {
  const task = await createFromCatalog([{ ...customAction, runtime_default: "codex" }], customAction.id);
  expect(task).toMatchObject({ actionId: customAction.id, runtime: "codex", codexIntegrationMode: "codextender" });
});

// @covers FR-01.74/AC09
it("stores Codextender when an opted-in custom action has no runtime preset", async () => {
  const task = await createFromCatalog([{ ...customAction, modal_fields: ["runtime"] }], customAction.id);
  expect(task).toMatchObject({ actionId: customAction.id, runtime: "codex", codexIntegrationMode: "codextender" });
});

// @covers FR-01.74/AC09
it("does not store a requested integration mode for a custom action without opt-in", async () => {
  const task = await createFromCatalog([customAction], customAction.id);
  expect(task).toMatchObject({ actionId: customAction.id, runtime: "codex" });
  expect(task?.codexIntegrationMode).toBeUndefined();
});

describe("createTasksRouter — POST /api/external/tasks — runtime (Codex Light AC1)", () => {
  it("persists runtime: \"codex\" when the request body sends it", async () => {
    const { app } = await makeApp();
    const res = await app.request("/api/external/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Codex task", cwd: "/projects/test", runtime: "codex" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { task: { runtime: string } };
    expect(body.task.runtime).toBe("codex");
  });

  it("defaults to \"claude\" when the request body omits runtime", async () => {
    const { app } = await makeApp();
    const res = await app.request("/api/external/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Claude task", cwd: "/projects/test" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { task: { runtime: string } };
    expect(body.task.runtime).toBe("claude");
  });

  it("rejects an unrecognized runtime value by falling back to \"claude\" (narrowed, not passed through raw)", async () => {
    const { app } = await makeApp();
    const res = await app.request("/api/external/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "T", cwd: "/projects/test", runtime: "gpt5" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { task: { runtime: string } };
    expect(body.task.runtime).toBe("claude");
  });
});
