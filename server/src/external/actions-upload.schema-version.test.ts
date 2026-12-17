/*
 * POST /api/projects/:id/actions-upload: schemaVersion handling (FR-01.27,
 * audit question `schema-version-upload`). A file written for a newer format
 * than this build understands, or with a malformed version, is refused and
 * nothing is stored. Split from actions-upload.test.ts (bloat ceiling).
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Hono } from "hono";
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../core/sdk-sessions-store.js";
import { SessionWatcher } from "../core/session-watcher.js";
import { createExternalRoutes } from "./routes.js";
import { clearActionsCache } from "../core/project-actions-loader.js";
import { ACTIONS_SCHEMA_VERSION } from "../core/contract-version.js";

function inMemoryStoreDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => {
      if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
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

function validPayload(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    defaults: { autonomy: "guided" },
    actions: [{ id: "new-task", label: "New task", kind: "external_launch", command_template: "claude" }],
    phases: [{ id: "build", label: "Build" }],
    preview: { enabled: "auto" },
  };
}

describe("POST /api/projects/:id/actions-upload: schemaVersion", () => {
  let app: Hono;
  let projectPath: string;
  const ID = "project-001";
  const post = (body: string) =>
    app.request(`/api/projects/${ID}/actions-upload`, { method: "POST", headers: { "Content-Type": "application/json" }, body });

  beforeEach(async () => {
    clearActionsCache();
    projectPath = mkdtempSync(path.join(tmpdir(), "actions-upload-ver-"));
    const store = new SdkSessionsStore("/store/sdk-sessions.json", inMemoryStoreDeps());
    await store.load();
    app = new Hono();
    app.route(
      "/",
      createExternalRoutes({
        store,
        watcher: new SessionWatcher({ projectsDir: projectPath }),
        getProjectById: (id) => (id === ID ? { id: ID, name: "demo", path: projectPath, shared: true } : undefined),
        getKnownProjectIds: () => new Set([ID]),
        ptyManager: { get: () => undefined },
      }),
    );
  });
  afterEach(() => rmSync(projectPath, { recursive: true, force: true }));

  // @covers FR-01.27
  it("refuses a newer schemaVersion: 400, message naming both versions, nothing stored", async () => {
    const dir = path.join(projectPath, ".shipwright-webui");
    mkdirSync(dir, { recursive: true });
    const existing = '{"schemaVersion":1,"keep":true}';
    writeFileSync(path.join(dir, "actions.json"), existing, "utf-8");

    const r = await post(JSON.stringify({ ...validPayload(), schemaVersion: ACTIONS_SCHEMA_VERSION + 1 }));
    expect(r.status).toBe(400);
    const body = (await r.json()) as { error: string; declared: number; supportedMax: number; message: string };
    expect(body.error).toBe("unsupported_schema_version");
    expect(body.declared).toBe(ACTIONS_SCHEMA_VERSION + 1);
    expect(body.supportedMax).toBe(ACTIONS_SCHEMA_VERSION);
    expect(body.message).toMatch(/newer/i);
    expect(readFileSync(path.join(dir, "actions.json"), "utf-8")).toBe(existing);
    expect(readdirSync(dir)).toEqual(["actions.json"]);
  });

  // @covers FR-01.27
  it("refuses a newer schemaVersion without creating the data folder at all", async () => {
    const r = await post(JSON.stringify({ ...validPayload(), schemaVersion: 99 }));
    expect(r.status).toBe(400);
    expect(existsSync(path.join(projectPath, ".shipwright-webui"))).toBe(false);
  });

  // @covers FR-01.27
  it("refuses a malformed schemaVersion (string, fraction, zero, negative, overflow, boolean) as invalid_schema_version", async () => {
    for (const raw of ['null', '"2"', "1.5", "0", "-1", "1e309", "true"]) {
      const r = await post(JSON.stringify(validPayload()).replace('"schemaVersion":1', `"schemaVersion":${raw}`));
      expect(r.status, raw).toBe(400);
      expect(((await r.json()) as { error: string }).error, raw).toBe("invalid_schema_version");
    }
    expect(existsSync(path.join(projectPath, ".shipwright-webui"))).toBe(false);
  });

  // @covers FR-01.27
  it("still accepts the supported schemaVersion (boundary: the known max itself)", async () => {
    const r = await post(JSON.stringify({ ...validPayload(), schemaVersion: ACTIONS_SCHEMA_VERSION }));
    expect(r.status).toBe(200);
  });
});
