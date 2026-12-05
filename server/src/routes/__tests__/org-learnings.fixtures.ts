/*
 * org-learnings.fixtures.ts - the shared setup of org-learnings.test and its split-off parts (pure move, nothing edited).
 */
import { afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { runLeadwrightCli, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

export const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner" }),
  writer: makeAssistant("writer", { name: "Content writer", status: "inactive" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

export const HASH = "0123456789abcdef";
export const NEW_HASH = "fedcba9876543210";
export const line = (n: number, folded: boolean) => ({ line: n, text: `- 2026-11-0${n}: learned thing ${n} → task-${n}`, hash: `${n}`.repeat(16).slice(0, 16), valid: true, folded });

export function listReply(command: "learning list" | "learning fold", folded: boolean, count = 5) {
  const lines = Array.from({ length: count }, (_, i) => line(i + 1, folded));
  return {
    contractVersion: 2,
    ok: true,
    command,
    id: "planner",
    lines,
    unfolded: folded ? 0 : count,
    listHash: folded ? NEW_HASH : HASH,
    remind: !folded && count >= 5,
    item: folded ? null : "item-1",
    path: "C:/leads/planner/learnings.md",
    ...(command === "learning fold" ? { folded: folded ? lines : [], changed: true } : {}),
  };
}

export let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-learnings-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

export function write(extra: Record<string, unknown> = {}) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), ...extra });
}

export function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runCli: typeof runLeadwrightCli = (root, args, options) => runLeadwrightCli(root, args, { ...options, spawn: spawn as never });
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  return { runCli, runOperatorCli, calls };
}

export const JSON_HEADERS = { "content-type": "application/json" };
export const BROWSER = { ...JSON_HEADERS, "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };
