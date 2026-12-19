/*
 * Fields a launch branch writes survive a chat start, and the start text of the pipeline branches (FR-01.86, unit 3, E-7, E-4).
 * The engine's launched mark owns `state`; the branch's other fields (run, phase task, master) are written by the route.
 */
import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createLaunchRouter } from "../routes.js";
import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../../../core/sdk-sessions-store.js";
import type { RunConfigReadResult } from "../../../core/run-config-reader.js";
import type { RunConfigV2 } from "../../../types/run-config-v2.js";
import type { LaunchChatPort } from "../chat-target.js";

const FIXTURE: RunConfigV2 = JSON.parse(readFileSync(path.join(__dirname, "..", "..", "..", "test", "fixtures", "run-config-v2-sample.json"), "utf-8"));

function memoryDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => {
      if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return files.get(p)!;
    },
    writeFile: async (p, data) => void (files.set(p, data), existing.add(p)),
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => void existing.add(p),
    ensureFile: (p) => void (files.has(p) || files.set(p, ""), existing.add(p)),
  };
}

async function rig(config: RunConfigV2) {
  const store = new SdkSessionsStore("/store/sdk-sessions.json", memoryDeps());
  await store.load();
  const starts: { text: string | undefined }[] = [];
  const port: LaunchChatPort = {
    facts: async () => ({ chatSelected: true, ineligible: false, terminalBusy: false }),
    originAllows: async () => true,
    start: async (_id, text) => {
      starts.push({ text });
      return { started: true };
    },
  };
  const reader: RunConfigReadResult = { status: "ok", config, diagnostics: { droppedPhaseTaskIds: [], warnings: [] } };
  const app = new Hono();
  app.route("/", createLaunchRouter({ store, ptyManager: { get: () => undefined }, getProjectById: (id) => (id === "p-1" ? { id: "p-1", name: "P", path: "/projects/fixture" } : undefined), runConfigReader: async () => reader, chatPort: port }));
  const post = (id: string, body: Record<string, unknown>): Promise<Response> => Promise.resolve(app.request(`/api/external/tasks/${id}/launch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { store, starts, post };
}

// @covers FR-01.86
describe("chat start through the pipeline branches (E-7: the branch's fields survive; E-4: its slash command is the start text)", () => {
  it("a phase task: start text is the phase's slash command; phase task id, run, phase and title are written without the state", async () => {
    const { store, starts, post } = await rig({ ...FIXTURE, mode: "multi_session" } as RunConfigV2);
    const t = store.create({ title: "shadow", cwd: "/projects/fixture", pluginDirs: [], projectId: "p-1", phaseTaskId: "ptk-cccc", runId: FIXTURE.runId, sessionUuid: "33333333-4444-4555-8666-777777777777", parentRunMaster: false });
    const res = await post(t.taskId, { phaseTaskRef: { phaseTaskId: "ptk-cccc" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { target: string; started: boolean; commands?: unknown };
    expect(body.target).toBe("chat");
    expect(body.commands).toBeUndefined();
    expect(starts).toEqual([{ text: "/shipwright-build" }]);
    const row = store.get(t.taskId)!;
    expect(row.phaseTaskId).toBe("ptk-cccc");
    expect(row.runId).toBe(FIXTURE.runId);
    expect(row.phase).toBe("build");
    expect(row.title).toBe("Run-a1b2 / build / 01-core");
    expect(row.state).toBe("draft");
  });

  it("a master run: start text is /shipwright-run; parentRunMaster and runId are stamped without the state", async () => {
    const { store, starts, post } = await rig({ ...FIXTURE, mode: "single_session", runId: "run-a1b2c3d4" } as RunConfigV2);
    const t = store.create({ title: "plain draft", cwd: "/projects/fixture", pluginDirs: [], projectId: "p-1" });
    const res = await post(t.taskId, { masterRun: true });
    expect(res.status).toBe(200);
    expect(starts).toEqual([{ text: "/shipwright-run" }]);
    const row = store.get(t.taskId)!;
    expect(row.parentRunMaster).toBe(true);
    expect(row.runId).toBe("run-a1b2c3d4");
    expect(row.state).toBe("draft");
  });
});
