/*
 * org-assistant.fixtures.ts - the shared setup of org-assistant.test and its split-off parts (pure move, nothing edited).
 */
import { afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { registerAssistantPageRoutes, type AssistantPageRouteDeps } from "../org-assistant.js";
import { runLeadwrightCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, scriptedSpawn, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { Hono } from "hono";

export const ASSISTANTS = {
  planner: makeAssistant("planner", {
    name: "Content planner",
    stage: "proposes",
    readRoots: ["C:/content"],
    budget: { window: "rolling-7d", usd: 20 },
  }),
  writer: makeAssistant("writer", {
    name: "Content writer",
    reports_to: "planner",
    stage: "acts",
    approver: "planner",
    wake: { event: { type: "output_approved", from: "planner" } },
  }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

export function output(assistant: string, day: number, status: string, extra: Record<string, unknown> = {}) {
  const base = { rev: 1, assistant, name: "content plan", ref: `plan-${day}.md`, at: `2026-11-${String(day).padStart(2, "0")}T08:00:00Z`, status };
  if (status === "approved") return { ...base, approvedBy: "you", ...extra };
  if (status === "rejected") return { ...base, reason: "too much video", ...extra };
  return { ...base, ...extra };
}

/** Twelve finished outputs of the planner (days 1..12), plus open ones and another assistant's. */
export function twelveFinished(): Record<string, unknown> {
  const outputs: Record<string, unknown> = {};
  for (let day = 1; day <= 12; day++) outputs[`o${day}`] = output("planner", day, day === 7 ? "rejected" : "approved");
  outputs.draft = output("planner", 20, "draft");
  outputs.proposed = output("planner", 21, "proposed");
  outputs.theirs = output("writer", 22, "approved");
  return outputs;
}

export let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-assistant-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

export function write(outputs?: unknown) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), ...(outputs === undefined ? {} : { outputs }) });
}

export function app(extra: Partial<AssistantPageRouteDeps> = {}) {
  const hono = new Hono();
  registerAssistantPageRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, ...extra });
  return hono;
}

/** The real WU B2 client over a scripted spawn. */
export function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runCli: typeof runLeadwrightCli = (root, args, options) => runLeadwrightCli(root, args, { ...options, spawn: spawn as never });
  return { runCli, calls, spawn };
}
