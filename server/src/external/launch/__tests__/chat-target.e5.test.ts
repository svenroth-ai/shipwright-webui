/*
 * E-5: every launch intent, driven through its real route branch, sends the chat the very text the terminal command passes as its one
 * positional (campaign, campaign step, master run, phase task, an action with a configured parameter, and a resume that sends nothing).
 * The yardstick is the dry-run command of the same request (FR-01.86, unit 3).
 */
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createLaunchRouter } from "../routes.js";
import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../../../core/sdk-sessions-store.js";
import { clearActionsCache } from "../../../core/project-actions-loader.js";
import type { RunConfigReadResult } from "../../../core/run-config-reader.js";
import type { RunConfigV2 } from "../../../types/run-config-v2.js";
import type { LaunchChatPort } from "../chat-target.js";
import { lastPositionalOfPosix } from "./posix-args.js";

const FIXTURE: RunConfigV2 = JSON.parse(readFileSync(path.join(__dirname, "..", "..", "..", "test", "fixtures", "run-config-v2-sample.json"), "utf-8"));
const SLUG = "2026-06-02-hook-consolidation";
const CAMPAIGN_MD = `---\ncampaign: ${SLUG}\nbranch_strategy: stacked\nstatus: active\n---\n\n# Campaign: ${SLUG}\n\n## Intent\n\nx\n\n## Sub-iterates\n\n| ID | Slug | Title | Status |\n|---|---|---|---|\n| B0 | phase-resolver | Resolver | pending |\n`;

function memoryDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return files.get(p)!; },
    writeFile: async (p, data) => void (files.set(p, data), existing.add(p)),
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => void existing.add(p),
    ensureFile: (p) => void (files.has(p) || files.set(p, ""), existing.add(p)),
  };
}

const roots: string[] = [];
afterEach(() => { clearActionsCache(); for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });

async function rig(config?: RunConfigV2) {
  const root = mkdtempSync(path.join(tmpdir(), "chat-e5-"));
  roots.push(root);
  const campaignDir = path.join(root, ".shipwright", "planning", "iterate", "campaigns", SLUG);
  mkdirSync(path.join(campaignDir, "sub-iterates"), { recursive: true });
  writeFileSync(path.join(campaignDir, "campaign.md"), CAMPAIGN_MD, "utf-8");
  writeFileSync(path.join(campaignDir, "sub-iterates", "B0-phase-resolver.md"), "# Sub-Iterate: B0\n", "utf-8");
  const store = new SdkSessionsStore("/store/sdk-sessions.json", memoryDeps());
  await store.load();
  const starts: (string | undefined)[] = [];
  const port: LaunchChatPort = {
    facts: async () => ({ chatSelected: true, ineligible: false, terminalBusy: false }),
    originAllows: async () => true,
    start: async (_id, text) => { starts.push(text); return { started: true }; },
  };
  const reader: RunConfigReadResult = config ? { status: "ok", config, diagnostics: { droppedPhaseTaskIds: [], warnings: [] } } : { status: "missing" };
  const app = new Hono();
  app.route("/", createLaunchRouter({ store, ptyManager: { get: () => undefined }, getProjectById: (id) => (id === "p-1" ? { id: "p-1", name: "P", path: root } : undefined), runConfigReader: async () => reader, chatPort: port }));
  const post = async (id: string, body: Record<string, unknown>) => (await app.request(`/api/external/tasks/${id}/launch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<{ target: string; started?: boolean; commands?: { posix: string } }>;
  return { root, store, starts, post };
}

/** Dry run first (the terminal command of the same request), then the real launch; the chat text must equal the command's positional. */
async function expectTextEqualsPositional(r: Awaited<ReturnType<typeof rig>>, taskId: string, body: Record<string, unknown>): Promise<string | undefined> {
  const dry = await r.post(taskId, { ...body, dryRun: true });
  expect(dry.target).toBe("terminal");
  const positional = lastPositionalOfPosix(dry.commands!.posix);
  expect(r.starts).toEqual([]);
  const real = await r.post(taskId, body);
  expect(real.target).toBe("chat");
  expect(r.starts).toHaveLength(1);
  expect(r.starts[0]).toBe(positional);
  return positional;
}

// @covers FR-01.86
describe("E-5: the chat's start text equals the command's positional, per launch intent", () => {
  it("campaign", async () => {
    const r = await rig();
    const t = r.store.create({ title: "c", cwd: r.root, pluginDirs: [], projectId: "p-1" });
    expect(await expectTextEqualsPositional(r, t.taskId, { campaignSlug: SLUG })).toBe(`/shipwright-iterate --campaign ${SLUG} --autonomous`);
  });

  it("campaign step", async () => {
    const r = await rig();
    const t = r.store.create({ title: "c", cwd: r.root, pluginDirs: [], projectId: "p-1" });
    const text = await expectTextEqualsPositional(r, t.taskId, { campaignStep: { slug: SLUG, stepId: "B0" } });
    expect(text).toContain("B0-phase-resolver.md");
  });

  it("master run", async () => {
    const r = await rig({ ...FIXTURE, mode: "single_session", runId: "run-a1b2c3d4" } as RunConfigV2);
    const t = r.store.create({ title: "m", cwd: r.root, pluginDirs: [], projectId: "p-1" });
    expect(await expectTextEqualsPositional(r, t.taskId, { masterRun: true })).toBe("/shipwright-run");
  });

  it("phase task", async () => {
    const r = await rig({ ...FIXTURE, mode: "multi_session" } as RunConfigV2);
    const t = r.store.create({ title: "p", cwd: r.root, pluginDirs: [], projectId: "p-1", phaseTaskId: "ptk-cccc", runId: FIXTURE.runId, sessionUuid: "33333333-4444-4555-8666-777777777777", parentRunMaster: false });
    expect(await expectTextEqualsPositional(r, t.taskId, { phaseTaskRef: { phaseTaskId: "ptk-cccc" } })).toBe("/shipwright-build");
  });

  it("an action with a configured parameter carries the parameter in both", async () => {
    const r = await rig();
    mkdirSync(path.join(r.root, ".shipwright-webui"), { recursive: true });
    writeFileSync(path.join(r.root, ".shipwright-webui", "actions.json"), JSON.stringify({
      schemaVersion: 1, defaults: { autonomy: "guided" }, phases: [{ id: "p", label: "P" }], preview: { enabled: false },
      actions: [{
        id: "tooled", label: "Tooled", kind: "external_launch", slash_command: "/x-tool",
        command_template: "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}",
        modal_fields: ["title", "description"],
        parameters: [{ name: "noreview", label: "Skip review", type: "boolean", cli_flag: "--noreview" }],
      }],
    }));
    clearActionsCache();
    const t = r.store.create({ title: "x", cwd: r.root, pluginDirs: [], projectId: "p-1" });
    const text = await expectTextEqualsPositional(r, t.taskId, { actionId: "tooled", phase: "p", description: "Do it", parameters: { noreview: true } });
    expect(text).toContain("--noreview");
    expect(text).toContain("Do it");
  });

  it("a genuine resume sends no text, and its command has no positional", async () => {
    const r = await rig();
    const t = r.store.create({ title: "r", cwd: r.root, pluginDirs: [], projectId: "p-1" });
    r.store.patch(t.taskId, { state: "idle", firstJsonlObservedAt: new Date().toISOString() });
    const dry = await r.post(t.taskId, { resume: true, dryRun: true });
    expect(lastPositionalOfPosix(dry.commands!.posix)).toBeUndefined();
    const real = await r.post(t.taskId, { resume: true });
    expect(real.target).toBe("chat");
    expect(r.starts).toEqual([undefined]);
  });
});
