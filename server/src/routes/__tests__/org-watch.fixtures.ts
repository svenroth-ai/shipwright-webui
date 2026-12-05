/*
 * org-watch.fixtures.ts - the shared setup of org-watch.test and its split-off parts (pure move, nothing edited).
 */
import { afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { registerWatchReadRoute, registerWatchWriteRoute } from "../org-watch.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

export const AT = "2026-12-03T10:00:00Z";
export const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Content writer", stage: "acts" }),
  sleeper: makeAssistant("sleeper", { name: "Sleeper", status: "inactive", stage: "watches" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

export let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "org-watch-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

export const write = (extra: Record<string, unknown> = {}) => writeLeadwrightState(root, { ...leadwrightStateDoc(ASSISTANTS), ...extra });

export const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

export function writeApp(replies: Scripted[] = []) {
  const { spawn, calls } = scriptedSpawn(replies);
  const hono = new Hono();
  registerWatchWriteRoute(hono, {
    leadsRoot: root,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => undefined }),
    runOperatorCli: ((r, args, options) => runLeadwrightOperatorCli(r, args, { ...options, spawn: spawn as never, secretDeps })) as typeof runLeadwrightOperatorCli,
  });
  return { hono, calls };
}
export const post = (hono: Hono, taskId: string, body: unknown, headers: Record<string, string> = BROWSER) =>
  hono.request(`/api/org/tasks/${taskId}/watch`, { method: "POST", headers, body: JSON.stringify(body) });

export function readApp() {
  const hono = new Hono();
  registerWatchReadRoute(hono, { leadsRoot: root });
  return hono;
}
export const get = (hono: Hono, taskId = "task-1") => hono.request(`/api/org/tasks/${taskId}/watch`, { headers: { "sec-fetch-site": "same-origin", origin: "http://localhost:5173" } });
