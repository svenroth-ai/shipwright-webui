/*
 * org-approvals.fixtures.ts - the shared setup of org-approvals.test and its split-off parts (pure move, nothing edited).
 */
import { afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { registerApprovalRoutes } from "../org-approvals.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

export const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Content writer", stage: "acts", approver: "planner" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

export const AT = "2026-12-02T10:00:00Z";
export const output = (over: Record<string, unknown> = {}) => ({ rev: 2, assistant: "planner", name: "Content plan", ref: "plans/week-49.md", status: "proposed", at: AT, ...over });
export const item = (over: Record<string, unknown> = {}) => ({ rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open", ...over });

export let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-approvals-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

export function write(extra: Record<string, unknown> = {}) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), outputs: { "out-1": output() }, items: { "item-1": item() }, ...extra });
}

export function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  return { runOperatorCli, calls };
}

export const JSON_HEADERS = { "content-type": "application/json" };
export const BROWSER = { ...JSON_HEADERS, "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

export function app(runOperatorCli?: typeof runLeadwrightOperatorCli, policy: TrustedOriginPolicy = resolveTrustedOrigins({}), honoHost = "127.0.0.1") {
  const audit: OperatorRouteAuditEntry[] = [];
  const hono = new Hono();
  registerApprovalRoutes(hono, {
    leadsRoot,
    honoHost,
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy, audit: (e) => audit.push(e) }),
    runOperatorCli,
  });
  return { hono, audit };
}

/** The item revision the Inbox sends with a decision (WU 5): added to every item approve/decline body unless a test sets its own. */
export const withRev = (route: string, body: unknown): unknown => (/\/items\/[^/]+\/(approve|decline)$/.test(route) && typeof body === "object" && body !== null && !("rev" in body) ? { rev: 1, ...(body as object) } : body);
export const post = (hono: Hono, route: string, body: unknown = {}, headers: Record<string, string> = BROWSER) =>
  hono.request(route, { method: "POST", headers, body: JSON.stringify(withRev(route, body)) });

export const itemReply = (command: "item approve" | "item decline", over: Record<string, unknown> = {}) => ({
  contractVersion: 2,
  ok: true,
  command,
  id: "item-1",
  kind: "output_approval",
  item: { rev: 2, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: command === "item approve" ? "approved" : "declined", decidedBy: "you" },
  output: { rev: 3, assistant: "planner", name: "Content plan", status: command === "item approve" ? "approved" : "rejected", at: AT, path: "C:/leads/x" },
  result: command === "item approve" ? "approved" : "rejected",
  event: "ev-1",
  ...over,
});

export const trustReply = (command: "state trust set" | "state trust clear", over: Record<string, unknown> = {}) => ({
  contractVersion: 2,
  ok: true,
  command,
  id: "writer",
  approver: "planner",
  trusted: command === "state trust set",
  changed: true,
  assistant: { rev: 5, name: "Content writer" },
  confirmedUnchanged: 3,
  ...over,
});
