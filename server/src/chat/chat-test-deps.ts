/*
 * chat-test-deps.ts — a ChatDeps with every seam faked and recordable
 * (FR-01.86). Test-only helper shared by the manager, route and wiring tests.
 */
import os from "node:os";
import path from "node:path";
import { mkdtempSync, mkdirSync } from "node:fs";

import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { PASTES_DIR } from "../terminal/image-paste.js";
import { fakeSpawn, TASK_UUID, type FakeChatChild, type SpawnCall } from "./chat-fake-child.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatManager } from "./chat-manager.js";
import type { ChatClientFrame } from "./chat-types.js";

export { TASK_UUID };

export function makeTask(over: Partial<ExternalTask> = {}, cwd?: string): ExternalTask {
  return { taskId: "t1", sessionUuid: TASK_UUID, cwd: cwd ?? os.tmpdir(), pluginDirs: [], state: "draft", title: "A task", projectId: "p1", runtime: "claude", ...over } as ExternalTask;
}

export interface Harness {
  deps: ChatDeps;
  children: FakeChatChild[];
  calls: SpawnCall[];
  tasks: Map<string, ExternalTask>;
  launched: string[];
  pty: { has: Set<string>; stopping: Map<string, number>; preflight: (id: string) => Promise<void> };
  state: { trusted: boolean; sessionMtime: number | null; sessionSize: number; taskView: "terminal" | "chat" | undefined; verdict: "not_assistant" | "assistant"; clock: number; cli: ReturnType<ChatDeps["resolveCli"]> };
  cwd: string;
}

export function harness(over: Partial<ExternalTask> = {}): Harness {
  const cwd = mkdtempSync(path.join(os.tmpdir(), "chat-test-"));
  mkdirSync(cwd, { recursive: true });
  const { spawn, children, calls } = fakeSpawn();
  const tasks = new Map<string, ExternalTask>([["t1", makeTask(over, cwd)]]);
  const launched: string[] = [];
  const pty = { has: new Set<string>(), stopping: new Map<string, number>(), preflight: async (_id: string): Promise<void> => undefined };
  const state: Harness["state"] = { trusted: true, sessionMtime: null, sessionSize: 100, taskView: "chat", verdict: "not_assistant", clock: 1_000_000, cli: { ok: true, file: "claude", prefix: [], version: null } };
  const deps: ChatDeps = {
    getTask: (id) => tasks.get(id),
    markLaunched: async (id) => void launched.push(id),
    saveThreadId: async (id, threadId) => {
      const t = tasks.get(id);
      if (t && !t.threadId) tasks.set(id, { ...t, threadId });
      return tasks.get(id)?.threadId ?? threadId;
    },
    pty: { has: (id) => pty.has.has(id), stoppingSince: (id) => pty.stopping.get(id) ?? null, preflight: (id) => pty.preflight(id) },
    sessionHeld: async () => false,
    classifyAssistant: () => ({ kind: state.verdict }) as ReturnType<ChatDeps["classifyAssistant"]>,
    folderTrust: () => (state.trusted ? { trusted: true, by: "test" } : { trusted: false, reason: "not trusted" }),
    findSession: async () => (state.sessionMtime === null ? null : { mtimeMs: state.sessionMtime, sizeBytes: state.sessionSize }),
    pastesDir: () => ({ dir: path.join(cwd, PASTES_DIR), central: false }),
    picturesDir: (task) => path.join(cwd, "central", "chat-pictures", task.taskId),
    resolveCli: () => state.cli,
    taskView: async () => state.taskView,
    spawn,
    env: () => ({ PATH: "x" }),
    now: () => state.clock,
    idleMs: 60_000,
    maxProcesses: 8,
  };
  return { deps, children, calls, tasks, launched, pty, state, cwd };
}

/** A client frame from a socket bound to the task's current session (an attach is made only when there is none yet). */
export function sendAs(mgr: ChatManager, taskId: string, frame: ChatClientFrame): ReturnType<ChatManager["handle"]> {
  return mgr.handle(taskId, frame, mgr.sessionOf(taskId) ?? mgr.attach(taskId, () => undefined).session);
}

/** A `findSession` that answers the first call (the earlier conversation's read) at once and holds every later one (the start's check) until `gate` opens. */
export function holdAfterFirst(gate: Promise<void>): () => Promise<null> {
  let calls = 0;
  return async () => { if (calls++ > 0) await gate; return null; };
}
