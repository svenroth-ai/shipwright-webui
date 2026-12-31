/*
 * "New campaign" through the real task routes: saved to the Backlog, edited, launched and resumed.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { CAMPAIGN_POINTER } from "../../core/sw-actions.js";
import { createExternalRoutes } from "../routes.js";

function inMemoryDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  return {
    readFile: async (p) => files.get(p) ?? "",
    writeFile: async (p, data) => { files.set(p, data); },
    existsSync: (p) => files.has(p),
    mkdirSync: () => {},
    ensureFile: (p) => { if (!files.has(p)) files.set(p, ""); },
  };
}

let dir: string;
let store: SdkSessionsStore;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "campaign-route-"));
  store = new SdkSessionsStore("/store/sdk-sessions.json", inMemoryDeps());
  await store.load();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function app(shipwrightVersion: "1.0" | "2.0") {
  const project = { id: "p1", name: "two", path: dir, settings: { shipwrightVersion } };
  return new Hono().route(
    "/",
    createExternalRoutes({
      store,
      watcher: new SessionWatcher({ projectsDir: dir }),
      ptyManager: { get: () => undefined },
      getProjectById: () => project,
      getKnownProjectIds: () => new Set(["p1"]),
    } as never),
  );
}

const send = (a: Hono, method: string, url: string, body: unknown) =>
  a.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function save(a: Hono): Promise<string> {
  const res = await send(a, "POST", "/api/external/tasks", {
    title: "Exports", description: "CSV", projectId: "p1", actionId: "new-campaign", cwd: dir,
  });
  const json = (await res.json()) as { task?: { taskId: string } };
  if (!json.task) throw new Error(`not saved: ${res.status} ${JSON.stringify(json)}`);
  return json.task.taskId;
}

const launch = async (a: Hono, id: string, body: unknown = {}) => {
  const res = await send(a, "POST", `/api/external/tasks/${id}/launch`, body);
  return { status: res.status, json: (await res.json()) as { commands?: { posix: string }; error?: string } };
};

// @covers FR-01.01
describe("New campaign through the task routes", () => {
  it("launches a saved and then edited task with the edited words, and resumes without the pointer", async () => {
    const two = app("2.0");
    const id = await save(two);
    const edit = await send(two, "PATCH", `/api/external/tasks/${id}`, { title: "Imports", description: "Bank files" });
    expect(edit.status).toBe(200);

    const first = await launch(two, id);
    expect(first.status).toBe(200);
    expect(first.json.commands?.posix).toContain(`${CAMPAIGN_POINTER} Imports Bank files`);
    expect(store.get(id)?.description).toBe("Bank files");

    store.patch(id, { firstJsonlObservedAt: new Date().toISOString() });
    const resumed = await launch(two, id, { resume: true });
    expect(resumed.json.commands?.posix).toContain("--resume");
    expect(resumed.json.commands?.posix).not.toContain("Plan a campaign");
  });

  it("is refused in a 1.0 project, which has no such action", async () => {
    const one = app("1.0");
    const out = await launch(one, await save(one));
    expect([out.status, out.json.error]).toEqual([400, "unknown_action_id"]);
  });

  it("leaves a 1.0 project its own action of the same id", async () => {
    mkdirSync(path.join(dir, ".shipwright-webui"));
    writeFileSync(
      path.join(dir, ".shipwright-webui", "actions.json"),
      JSON.stringify({
        schemaVersion: 1,
        phases: [],
        actions: [{
          id: "new-campaign", label: "Marketing", kind: "external_launch", slash_command: "/marketing",
          command_template: "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}",
        }],
      }),
    );
    const one = app("1.0");
    const out = await launch(one, await save(one));
    expect(out.json.commands?.posix).toContain("'/marketing CSV'");
    expect(out.json.commands?.posix).not.toContain("Campaign: ");
  });
});
