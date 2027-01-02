/*
 * The launch route's choice of target and its chat start (FR-01.86, unit 3, E-1 to E-10).
 *
 * The chat engine is replaced by a recording port; the command strings of the same launch (a dry run)
 * are the yardstick for the start text (E-5: the text equals the one positional of the command).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { Hono } from "hono";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createLaunchRouter, type LaunchRouterDeps } from "../routes.js";
import { SdkSessionsStore, type ExternalTask, type SdkSessionsStoreDeps } from "../../../core/sdk-sessions-store.js";
import { clearActionsCache } from "../../../core/project-actions-loader.js";
import { ChatRefusal } from "../../../chat/chat-types.js";
import type { ChatLaunchFacts } from "../../../chat/chat-registry.js";
import type { LaunchChatPort } from "../chat-target.js";
import { createChatOriginVerdict } from "../../../chat/chat-guard.js";
import type { TrustedOriginPolicy } from "../../../lib/resolveTrustedOrigins.js";
import { lastPositionalOfPosix } from "./posix-args.js";

// A Codex launch asks whether `codex --version` runs; no test machine has to have it installed.
vi.mock("../../../core/readiness-probe-run.js", async (actual) => ({
  ...(await actual<typeof import("../../../core/readiness-probe-run.js")>()),
  defaultRunShim: async () => ({ ok: true, stdout: "codex-cli 0.171.0", stderr: "" }),
}));

function memoryDeps(failPersist?: { on: boolean }): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => {
      if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return files.get(p)!;
    },
    writeFile: async (p, data) => {
      if (failPersist?.on) throw new Error("disk full");
      files.set(p, data);
      existing.add(p);
    },
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => void existing.add(p),
    ensureFile: (p) => {
      if (!files.has(p)) files.set(p, "");
      existing.add(p);
    },
  };
}

const OWN = "http://localhost:3847";
const SAME_ORIGIN = { origin: OWN, "sec-fetch-site": "same-origin" };
const policyOf = (mode: TrustedOriginPolicy["mode"]): TrustedOriginPolicy => ({
  mode,
  isAllowed: (o) => mode === "any" || o === OWN,
  isOwnOrigin: (o) => o === OWN,
  describe: () => "test",
});

interface Rig {
  app: Hono;
  store: SdkSessionsStore;
  starts: { taskId: string; text: string | undefined }[];
  facts: ChatLaunchFacts;
  port: { startImpl: (taskId: string, text: string | undefined) => Promise<{ started: boolean }> };
  persist: { on: boolean };
  guardCalls: string[];
  projectPath: string;
}

const roots: string[] = [];
afterEach(() => {
  clearActionsCache();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

async function rig(over: Partial<LaunchRouterDeps> = {}, policyMode: TrustedOriginPolicy["mode"] = "loopback"): Promise<Rig> {
  const persist = { on: false };
  const store = new SdkSessionsStore("/store/sdk-sessions.json", memoryDeps(persist));
  await store.load();
  const projectPath = mkdtempSync(path.join(tmpdir(), "chat-target-"));
  roots.push(projectPath);
  const starts: Rig["starts"] = [];
  const facts: ChatLaunchFacts = { chatSelected: true, ineligible: false, terminalBusy: false };
  const handle: Rig["port"] = { startImpl: async () => ({ started: true }) };
  const guardCalls: string[] = [];
  const verdict = createChatOriginVerdict({ policy: policyOf(policyMode), audit: (e) => void guardCalls.push(`${e.outcome}:${e.reason ?? ""}`) });
  const port: LaunchChatPort = {
    facts: async () => facts,
    originAllows: verdict,
    start: async (taskId, text) => {
      starts.push({ taskId, text });
      return handle.startImpl(taskId, text);
    },
  };
  const app = new Hono();
  app.route("/", createLaunchRouter({
    store,
    ptyManager: { get: () => undefined },
    getProjectById: (id) => (id === "p-1" ? { id: "p-1", name: "P", path: projectPath } : undefined),
    runConfigReader: async () => ({ status: "missing" }),
    chatPort: port,
    ...over,
  }));
  return { app, store, starts, facts, port: handle, persist, guardCalls, projectPath };
}

const post = (r: Rig, taskId: string, body: Record<string, unknown>, headers: Record<string, string> = SAME_ORIGIN): Promise<Response> =>
  Promise.resolve(r.app.request(`/api/external/tasks/${taskId}/launch`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));

const mk = (r: Rig, over: Partial<ExternalTask> = {}): ExternalTask =>
  r.store.create({ title: "A task", cwd: r.projectPath, pluginDirs: [], projectId: "p-1", ...over });

interface Answer { target?: string; started?: boolean; warning?: string; commands?: { posix: string }; task?: ExternalTask; error?: string }

// @covers FR-01.86
describe("launch route: start text per launch intent equals the positional of the command (E-4, E-5)", () => {
  const description = "Fix the label\n  and the second line";
  const cases: { name: string; body: Record<string, unknown>; positional: boolean }[] = [
    { name: "new-iterate guided with parameters and a multi-line description", body: { actionId: "new-iterate", description, autonomy: "guided" }, positional: true },
    { name: "new-iterate autonomous", body: { actionId: "new-iterate", description: "Do it", autonomy: "autonomous" }, positional: true },
    { name: "new-task with a namespaced phase", body: { actionId: "new-task", phase: "plan", phaseLabel: "Plan", description: "Plan it" }, positional: true },
    { name: "new-pipeline", body: { actionId: "new-pipeline", description: "Build all" }, positional: true },
    { name: "new-plain with a description", body: { actionId: "new-plain", description: "Just a brief" }, positional: true },
    { name: "new-plain without a description (no positional)", body: { actionId: "new-plain" }, positional: false },
    { name: "the plain fallback without an action (no positional)", body: {}, positional: false },
  ];
  for (const c of cases) {
    it(`${c.name}`, async () => {
      const r = await rig();
      const t = mk(r);
      const dry = (await (await post(r, t.taskId, { ...c.body, dryRun: true })).json()) as Answer;
      expect(dry.target).toBe("terminal"); // a preview never starts anything
      expect(r.starts).toEqual([]);
      const res = await post(r, t.taskId, c.body);
      expect(res.status).toBe(200);
      const positional = lastPositionalOfPosix(dry.commands!.posix);
      if (c.positional) {
        expect(r.starts).toHaveLength(1);
        expect(r.starts[0]!.text).toBe(positional);
      } else {
        expect(positional).toBeUndefined();
        expect(r.starts[0]?.text).toBeUndefined();
      }
    });
  }
});

describe("launch route: the target is one rule on the server (E-1, E-2, E-3)", () => {
  // @covers FR-01.86
  it("chat selected: answers target chat with no commands, starts the chat, and the start mark is left to the engine (state and launchedAt untouched by the route)", async () => {
    const r = await rig();
    const t = mk(r);
    const res = await post(r, t.taskId, { actionId: "new-iterate", description: "Do it", phase: "", autonomy: "guided" });
    const body = (await res.json()) as Answer;
    expect(res.status).toBe(200);
    expect(body.target).toBe("chat");
    expect(body.started).toBe(true);
    expect("commands" in body).toBe(false);
    expect(r.starts[0]!.text).toBe("/shipwright-iterate Do it");
    const row = r.store.get(t.taskId)!;
    expect(row.state).toBe("draft"); // the engine's launched mark (not part of this fake) sets it
    expect(row.launchedAt).toBeUndefined();
    expect(row.actionId).toBe("new-iterate"); // the branch's other fields are written (E-7)
    expect(row.description).toBe("Do it");
  });

  // @covers FR-01.86
  it("terminal selected or never set: answers target terminal with the same commands as a dry run, starts nothing", async () => {
    const r = await rig();
    r.facts.chatSelected = false;
    const t = mk(r);
    const dry = (await (await post(r, t.taskId, { actionId: "new-iterate", description: "Do it", dryRun: true })).json()) as Answer;
    const res = (await (await post(r, t.taskId, { actionId: "new-iterate", description: "Do it" })).json()) as Answer;
    expect(res.target).toBe("terminal");
    expect(res.commands).toEqual(dry.commands);
    expect(r.starts).toEqual([]);
    expect(r.store.get(t.taskId)!.state).toBe("awaiting_external_start");
  });

  // @covers FR-01.86
  it("no chat engine installed: the terminal path", async () => {
    const r = await rig({ chatPort: { facts: async () => null, start: async () => ({ started: true }), originAllows: async () => true } });
    const t = mk(r);
    const res = (await (await post(r, t.taskId, {})).json()) as Answer;
    expect(res.target).toBe("terminal");
  });

  // @covers FR-01.86
  it("a task the chat never runs (Codex, claimed, an assistant's) and a task with a terminal go to the terminal", async () => {
    for (const set of [(f: ChatLaunchFacts) => void (f.ineligible = true), (f: ChatLaunchFacts) => void (f.terminalBusy = true)]) {
      const r = await rig();
      set(r.facts);
      const t = mk(r);
      const res = (await (await post(r, t.taskId, {})).json()) as Answer;
      expect(res.target).toBe("terminal");
      expect(r.starts).toEqual([]);
    }
  });

  // @covers FR-01.86
  it("a launch that cannot be reproduced in the chat (a custom template with a literal flag) goes to the terminal, command unchanged", async () => {
    const r = await rig();
    mkdirSync(path.join(r.projectPath, ".shipwright-webui"), { recursive: true });
    writeFileSync(path.join(r.projectPath, ".shipwright-webui", "actions.json"), JSON.stringify({
      schemaVersion: 1,
      defaults: { autonomy: "guided" },
      actions: [{ id: "flagged", label: "Flagged", kind: "external_launch", slash_command: "/x-tool", command_template: "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} --model haiku {task.initial_prompt}", modal_fields: ["title", "description"] }],
      phases: [{ id: "p", label: "P" }],
      preview: { enabled: false },
    }));
    clearActionsCache();
    const t = mk(r);
    const res = (await (await post(r, t.taskId, { actionId: "flagged", phase: "p", description: "Do it" })).json()) as Answer;
    expect(res.target).toBe("terminal");
    expect(res.commands!.posix).toContain("--model haiku");
    expect(r.starts).toEqual([]);
  });

  // @covers FR-01.86
  it("a live chat is no refusal for a launch that goes to the chat, but stays one for the terminal path (E-2)", async () => {
    const live = (): string | null => "chat_session_running";
    const chat = await rig({ launchRefusal: live });
    const t1 = mk(chat);
    expect(((await (await post(chat, t1.taskId, {})).json()) as Answer).target).toBe("chat");
    const term = await rig({ launchRefusal: live });
    term.facts.chatSelected = false;
    const t2 = mk(term);
    const res = await post(term, t2.taskId, {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as Answer).error).toBe("chat_session_running");
  });

  // @covers FR-01.86
  it("a live chat and a launch that fails validation before it can pick a target answers chat_session_running, not the validation error (E-2)", async () => {
    const r = await rig({ launchRefusal: () => "chat_session_running" });
    const t = mk(r);
    for (const body of [{ actionId: "no-such-action", description: "x" }, { phaseTaskRef: { phaseTaskId: "abcdef012345" } }, { parameters: ["x"] }]) {
      const res = await post(r, t.taskId, body);
      expect(res.status).toBe(409);
      expect(((await res.json()) as Answer).error).toBe("chat_session_running");
    }
    expect(r.starts).toEqual([]);
  });

  // @covers FR-01.86
  it("Resume on an idle task with target chat answers target chat, started false, and the task stays idle (E-7)", async () => {
    const r = await rig();
    r.port.startImpl = async () => ({ started: false });
    const t = mk(r);
    r.store.patch(t.taskId, { state: "idle", firstJsonlObservedAt: new Date().toISOString() } as Partial<ExternalTask>);
    const res = await post(r, t.taskId, { resume: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ target: "chat", started: false });
    expect(r.store.get(t.taskId)!.state).toBe("idle");
    expect(r.starts).toEqual([{ taskId: t.taskId, text: undefined }]);
  });

  // @covers FR-01.86
  it("the assistant refusals stay for a chat launch", async () => {
    const r = await rig({ launchRefusal: () => "assistant_task_uses_start_route" });
    const t = mk(r);
    const res = await post(r, t.taskId, {});
    expect(res.status).toBe(409);
    expect(r.starts).toEqual([]);
  });
});

describe("launch route: refusals, errors and the access guard (E-7 to E-10)", () => {
  // @covers FR-01.86
  it("a refusal of the chat answers 409 with its code and changes nothing (the task does not move to awaiting launch)", async () => {
    const r = await rig();
    r.port.startImpl = async () => {
      throw new ChatRefusal("folder_not_trusted", "not trusted");
    };
    const t = mk(r);
    const res = await post(r, t.taskId, { actionId: "new-iterate", description: "Do it" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as Answer).error).toBe("folder_not_trusted");
    const row = r.store.get(t.taskId)!;
    expect(row.state).toBe("draft");
    expect(row.actionId).toBeUndefined();
    expect(row.description).toBeUndefined();
  });

  // @covers FR-01.86
  it("started false (nothing to send, already started): answers 200 started false and leaves state and launchedAt alone", async () => {
    const r = await rig();
    r.port.startImpl = async () => ({ started: false });
    const t = mk(r);
    const res = (await (await post(r, t.taskId, {})).json()) as Answer;
    expect(res.target).toBe("chat");
    expect(res.started).toBe(false);
    expect(r.store.get(t.taskId)!.state).toBe("draft");
  });

  // @covers FR-01.86
  it("a failed launch (launch_failed, jsonl_missing) that now runs in the chat leaves the failure state; one that did not start stays (AC-5)", async () => {
    for (const failed of ["launch_failed", "jsonl_missing"] as const) {
      const r = await rig();
      const t = mk(r);
      r.store.patch(t.taskId, { state: failed });
      const ok = (await (await post(r, t.taskId, { actionId: "new-iterate", description: "Do it" })).json()) as Answer;
      expect(ok.started).toBe(true);
      const row = r.store.get(t.taskId)!;
      expect(row.state).toBe("awaiting_external_start");
      expect(row.launchedAt).toBeDefined();
      expect(ok.task!.state).toBe("awaiting_external_start");

      const r2 = await rig();
      r2.port.startImpl = async () => ({ started: false });
      const t2 = mk(r2);
      r2.store.patch(t2.taskId, { state: failed });
      await post(r2, t2.taskId, {});
      expect(r2.store.get(t2.taskId)!.state).toBe(failed);
    }
  });

  // @covers FR-01.86
  it("a persist failure after the chat started is a warning, never an error status (E-8)", async () => {
    const r = await rig();
    const t = mk(r);
    r.persist.on = true;
    const res = await post(r, t.taskId, { actionId: "new-iterate", description: "Do it" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Answer;
    expect(body.started).toBe(true);
    expect(body.warning).toMatch(/could not be saved/);
  });

  // @covers FR-01.86
  it("a request the route refuses before the target (done task, wrong claim, bad body) causes no chat start (E-10)", async () => {
    const r = await rig();
    const done = mk(r);
    r.store.patch(done.taskId, { state: "done" });
    expect((await post(r, done.taskId, {})).status).toBe(409);
    const claimed = mk(r);
    r.store.patch(claimed.taskId, { claimToken: "someone-elses", claimExpiresAt: new Date(Date.now() + 60_000).toISOString() } as Partial<ExternalTask>);
    expect((await post(r, claimed.taskId, {})).status).toBe(409);
    const bad = mk(r);
    expect((await post(r, bad.taskId, { parameters: ["x"] })).status).toBe(400);
    expect(r.starts).toEqual([]);
  });

  // @covers FR-01.86
  it("a dry run starts nothing and answers target terminal", async () => {
    const r = await rig();
    const t = mk(r);
    const res = (await (await post(r, t.taskId, { dryRun: true })).json()) as Answer;
    expect(res.target).toBe("terminal");
    expect(r.starts).toEqual([]);
    expect(r.store.get(t.taskId)!.state).toBe("draft");
  });
});

describe("launch route: only a request the chat guard passes may start a chat (review round 3)", () => {
  const launch = { actionId: "new-iterate", description: "Do it" };
  const cases: [string, Record<string, string>, TrustedOriginPolicy["mode"]][] = [
    ["a cross-site request", { origin: "http://evil.example", "sec-fetch-site": "cross-site" }, "loopback"],
    ["a foreign Origin without fetch metadata", { origin: "http://evil.example" }, "loopback"],
    ["a request without an Origin", {}, "loopback"],
    ["a same-origin request while the policy trusts any origin", SAME_ORIGIN, "any"],
  ];
  for (const [name, headers, mode] of cases) {
    // @covers FR-01.86
    it(`${name} starts no chat and gets the terminal answer`, async () => {
      const r = await rig({}, mode);
      const t = mk(r);
      const res = await post(r, t.taskId, launch, headers);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Answer;
      expect(body.target).toBe("terminal");
      expect(body.commands).toBeDefined();
      expect(r.starts).toEqual([]);
    });
  }

  // @covers FR-01.86
  it("a refused request meets the one-writer refusal as before when a chat lives", async () => {
    const r = await rig({ launchRefusal: () => "chat_session_running" });
    const t = mk(r);
    const res = await post(r, t.taskId, launch, {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as Answer).error).toBe("chat_session_running");
    expect(r.starts).toEqual([]);
  });

  // @covers FR-01.86
  it("a same-origin request still starts the chat, and the guard audits it", async () => {
    const r = await rig();
    const t = mk(r);
    const body = (await (await post(r, t.taskId, launch)).json()) as Answer;
    expect(body.target).toBe("chat");
    expect(r.starts).toHaveLength(1);
    expect(r.guardCalls).toEqual(["passed:"]);
  });
});

describe("launch route: the chat runs in the folder the terminal command would run in (review round 3)", () => {
  // @covers FR-01.86
  it("an action launch of a task whose cwd is a subfolder of the project goes to the terminal with Chat selected", async () => {
    const r = await rig();
    const sub = path.join(r.projectPath, "sub");
    mkdirSync(sub);
    const t = mk(r, { cwd: sub });
    const body = (await (await post(r, t.taskId, { actionId: "new-iterate", description: "Do it" })).json()) as Answer;
    expect(body.target).toBe("terminal");
    expect(body.commands).toBeDefined();
    expect(r.starts).toEqual([]);
  });

  // @covers FR-01.86
  it("a cwd that is the project folder spelled differently (trailing separator, dot segment) still goes to the chat", async () => {
    const r = await rig();
    const t = mk(r, { cwd: path.join(r.projectPath, ".") + path.sep });
    const body = (await (await post(r, t.taskId, { actionId: "new-iterate", description: "Do it" })).json()) as Answer;
    expect(body.target).toBe("chat");
  });
});

describe("a Codex task launched into the chat", () => {
  it.each([
    ["a fresh one sends Codex's own first message", {}, "fresh"],
    ["a known thread is resumed with nothing sent", { threadId: "thr-1" }, "resume"],
  ])("%s", async (_what, over, kind) => { // @covers FR-01.86
    const r = await rig();
    const task = mk(r, { runtime: "codex", description: "Do the thing" });
    r.store.patch(task.taskId, over);
    const answer = (await (await post(r, task.taskId, { actionId: "new-plain" })).json()) as Answer;
    expect(answer.target ?? answer.error).toBe("chat");
    expect(r.starts).toHaveLength(1);
    if (kind === "resume") expect(r.starts[0]!.text).toBeUndefined();
    else {
      expect(r.starts[0]!.text).toContain("Do the thing");
      expect(r.starts[0]!.text).not.toMatch(/^\//);
    }
  });
});
