/*
 * A launch the chat cannot take makes the task a terminal task (FR-01.86, unit 4, R-17): the launch route hands the task to the terminal
 * through the handover module BEFORE it patches the launch state; a refusal of that handover changes nothing.
 */
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createLaunchRouter } from "../routes.js";
import { SdkSessionsStore, type ExternalTask, type SdkSessionsStoreDeps } from "../../../core/sdk-sessions-store.js";
import { clearActionsCache } from "../../../core/project-actions-loader.js";
import { taskShownAsChat } from "../../../chat/task-view.js";
import type { LaunchChatPort } from "../chat-target.js";
import { switchTaskView, type HandoverChat } from "../../task-view/handover.js";

function memoryDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return files.get(p)!; },
    writeFile: async (p, d) => { files.set(p, d); existing.add(p); },
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => void existing.add(p),
    ensureFile: (p) => { if (!files.has(p)) files.set(p, ""); existing.add(p); },
  };
}

const roots: string[] = [];
afterEach(() => { clearActionsCache(); for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });

const FLAGGED = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} --model haiku {task.initial_prompt}";
const PLAIN = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}";

async function rig(opts: { live?: boolean; answerOpen?: boolean; template?: string; subfolder?: boolean; refusal?: string } = {}) {
  const store = new SdkSessionsStore("/store/sdk-sessions.json", memoryDeps());
  await store.load();
  const projectPath = mkdtempSync(path.join(tmpdir(), "launch-handover-"));
  roots.push(projectPath);
  mkdirSync(path.join(projectPath, ".shipwright-webui"), { recursive: true });
  writeFileSync(path.join(projectPath, ".shipwright-webui", "actions.json"), JSON.stringify({
    schemaVersion: 1, defaults: { autonomy: "guided" }, phases: [{ id: "p", label: "P" }], preview: { enabled: false },
    actions: [{ id: "custom", label: "Custom", kind: "external_launch", slash_command: "/x-tool", command_template: opts.template ?? FLAGGED, modal_fields: ["title", "description"] }],
  }));
  clearActionsCache();
  const cwd = opts.subfolder ? path.join(projectPath, "sub") : projectPath;
  if (opts.subfolder) mkdirSync(cwd);
  const ended: string[] = [];
  // A running answer is a live chat: the state "not live but answering" does not exist. The launch refusal reads the SAME liveness as production.
  let live = opts.live === true || opts.answerOpen === true;
  const chat: HandoverChat = {
    isLive: () => live,
    endTask: (id, reason) => { ended.push(`${id}:${reason}`); live = false; },
    facts: async () => ({ settingChat: true, ineligible: null, answerOpen: opts.answerOpen === true }),
    answerOpenNow: () => opts.answerOpen === true,
  };
  const ptyManager = { get: () => undefined };
  const port: LaunchChatPort = {
    facts: async (t) => ({ chatSelected: taskShownAsChat("chat", t), ineligible: false, terminalBusy: false }),
    originAllows: async () => true,
    start: async () => ({ started: true }),
  };
  const app = new Hono();
  app.route("/", createLaunchRouter({
    store, ptyManager, chatPort: port,
    getProjectById: (id) => (id === "p-1" ? { id: "p-1", name: "P", path: projectPath } : undefined),
    runConfigReader: async () => ({ status: "missing" }),
    launchRefusal: (_t, ignoreLiveChat) => (live && !ignoreLiveChat ? "chat_session_running" : opts.refusal ?? null), // production order: a live chat first
    toTerminal: (id) => switchTaskView({ store, pty: ptyManager, chat }, id, "terminal", false),
  }));
  const task = store.create({ title: "A task", cwd, pluginDirs: [], projectId: "p-1" });
  const launch = () => app.request(`/api/external/tasks/${task.taskId}/launch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actionId: "custom", phase: "p", description: "Do it" }) });
  return { app, store, task, launch, ended, isLive: () => live };
}
const stored = (r: Awaited<ReturnType<typeof rig>>): ExternalTask => r.store.get(r.task.taskId)!;

describe("a launch the chat cannot take, for a task shown as a chat", () => {
  // @covers FR-01.86
  it.each([
    ["a template with a literal flag (not reproducible)", { template: FLAGGED }],
    ["a task folder that is not the project folder", { template: PLAIN, subfolder: true }],
  ])("%s: the task becomes a terminal task, the launch state is patched, the commands are returned and a shell may be created", async (_n, opts) => {
    const r = await rig(opts);
    expect(taskShownAsChat("chat", stored(r))).toBe(true);
    const res = await r.launch();
    const body = (await res.json()) as { target: string; commands?: { posix: string }; task: ExternalTask };
    expect(res.status).toBe(200);
    expect(body.target).toBe("terminal");
    expect(body.commands?.posix).toContain("claude");
    expect(body.task.view).toBe("terminal");
    expect(stored(r).view).toBe("terminal");
    expect(stored(r).state).not.toBe("draft"); // the launch state is patched
    expect(taskShownAsChat("chat", stored(r))).toBe(false); // so the create gate lets a shell be created
    expect(r.ended).toEqual([`${r.task.taskId}:view_switched`]);
  });

  // @covers FR-01.86
  it("a running answer: 409 view_switch_needs_confirm, nothing changed, the chat still lives", async () => {
    const r = await rig({ answerOpen: true });
    const res = await r.launch();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("view_switch_needs_confirm");
    expect(stored(r).view).toBeUndefined();
    expect(stored(r).state).toBe("draft");
    expect(stored(r).launchedAt).toBeUndefined();
    expect(r.ended).toEqual([]);
    expect(r.isLive()).toBe(true);
  });

  // @covers FR-01.86
  it("an idle live chat does not stop the launch: the chat is ended with view_switched, the task becomes a terminal task, the launch state is patched, the commands are returned", async () => {
    const r = await rig({ live: true });
    const res = await r.launch();
    const body = (await res.json()) as { target: string; commands?: { posix: string }; task: ExternalTask };
    expect(res.status).toBe(200);
    expect(body.target).toBe("terminal");
    expect(body.commands?.posix).toContain("--model haiku");
    expect(stored(r).view).toBe("terminal");
    expect(stored(r).state).not.toBe("draft");
    expect(r.ended).toEqual([`${r.task.taskId}:view_switched`]);
    expect(r.isLive()).toBe(false);
  });

  // @covers FR-01.86
  it("a different refusal still wins over the handover", async () => {
    const r = await rig({ live: true, refusal: "terminal_still_running" });
    const res = await r.launch();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("terminal_still_running");
    expect(stored(r).view).toBeUndefined();
    expect(r.ended).toEqual([]);
  });

  // @covers FR-01.86
  it("a launch state that cannot be saved after the handover undoes the patch and answers 409 view_not_saved with the stored task", async () => {
    const r = await rig();
    let calls = 0;
    const realPersist = r.store.persist.bind(r.store);
    r.store.persist = async () => { calls++; if (calls >= 2) throw new Error("disk full"); return realPersist(); }; // 1st: the handover's write; 2nd: the launch state
    const res = await r.launch();
    const body = (await res.json()) as { error: string; task?: ExternalTask };
    expect(res.status).toBe(409);
    expect(body.error).toBe("view_not_saved");
    expect(body.task?.view).toBe("terminal");
    expect(stored(r).view).toBe("terminal");
    expect(stored(r).state).toBe("draft"); // the in-memory patch was undone
    expect(stored(r).launchedAt).toBeUndefined();
  });

  // @covers FR-01.86
  it("a dry run changes nothing and hands nothing over", async () => {
    const r = await rig();
    const res = await r.app.request(`/api/external/tasks/${r.task.taskId}/launch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actionId: "custom", phase: "p", description: "x", dryRun: true }) });
    expect(((await res.json()) as { target: string }).target).toBe("terminal");
    expect(stored(r).view).toBeUndefined();
    expect(stored(r).state).toBe("draft");
    expect(r.ended).toEqual([]);
  });

  // @covers FR-01.86
  it("R-19d: a live chat does not hide another refusal: the other code is answered and nothing is handed over", async () => {
    const r = await rig({ live: true, refusal: "assistant_task_uses_start_route" });
    const res = await r.launch();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("assistant_task_uses_start_route");
    expect(stored(r).view).toBeUndefined();
    expect(r.ended).toEqual([]);
    expect(r.isLive()).toBe(true);
  });
});
