/*
 * wake-create.fixtures.ts - the shared setup of wake-create.test and its split-off parts (pure move, nothing edited).
 */
import { Hono } from "hono";
import { beforeEach } from "vitest";
import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { STORE_PATH, inMemoryDeps } from "../_lead-fields-tag-filter-harness.js";
import { createTasksRouter } from "./routes.js";

export const TOKEN = "D".repeat(43);
export const LEADS_ROOT = "/leads";
export const verifyToken = (presented: string): DaemonTokenCheck => (presented === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" });
export const DAEMON = { "x-leadwright-daemon-token": TOKEN };
export const WAKE = { leadTaskKind: "wake", idempotencyKey: "wake:planner:w-1", title: "planner wakes (schedule)", description: "due since 09:00" };

export let deps: SdkSessionsStoreDeps;
export let store: SdkSessionsStore;
export let app: Hono;

export function appFor(s: SdkSessionsStore): Hono {
  const a = new Hono();
  a.route("/", createTasksRouter({ store: s, watcher: new SessionWatcher({ projectsDir: "/fake/projects" }), ptyManager: { get: () => undefined }, leadsRoot: LEADS_ROOT, verifyToken }));
  return a;
}

beforeEach(async () => {
  deps = inMemoryDeps();
  store = new SdkSessionsStore(STORE_PATH, deps);
  await store.load();
  app = appFor(store);
});

export const create = (body: Record<string, unknown>, headers: Record<string, string> = {}, a: Hono = app) =>
  a.request("/api/external/tasks", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

export type Reply = { task?: { taskId: string; leadTaskKind?: string; idempotencyKey?: string; idempotencyBodyHash?: string; projectId: string; cwd: string; state: string }; reused?: boolean; error?: string };
