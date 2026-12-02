/*
 * Drift-guard: the Task-state vocabulary is mirrored across the two independent
 * npm workspaces (CLAUDE.md DO-NOT guard #7 — server and client never import
 * each other). The palette, the limits and the shape of a state live in BOTH
 * `server/src/core/task-states.ts` and `client/src/lib/taskStates.ts`; if they
 * drift, Settings could offer a colour or length the PUT route rejects.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Reads the client file as TEXT — not an import — so it does not itself
 * violate the cross-package rule (sibling of task-editability-mirror.test.ts).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  BUILTIN_TASK_STATES,
  MAX_CUSTOM_TASK_STATES,
  MAX_TASK_STATE_LABEL,
  TASK_STATE_COLORS,
} from "../core/task-states";

const SERVER_SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(SERVER_SRC, "../..");
const server = readFileSync(resolve(SERVER_SRC, "core/task-states.ts"), "utf8");
const client = readFileSync(resolve(REPO_ROOT, "client/src/lib/taskStates.ts"), "utf8");

const tuple = (src: string, name: string): string[] => {
  const m = new RegExp(`${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`).exec(src);
  if (!m) throw new Error(`no ${name} literal`);
  return [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]);
};
const num = (src: string, name: string): number => {
  const m = new RegExp(`${name}\\s*=\\s*(\\d+)`).exec(src);
  if (!m) throw new Error(`no ${name}`);
  return Number(m[1]);
};
/** The members of `interface TaskStateDef { … }`, whitespace-normalized, comments stripped. */
const defShape = (src: string): string[] => {
  const m = /export interface TaskStateDef\s*\{([\s\S]*?)\n\}/.exec(src);
  if (!m) throw new Error("no TaskStateDef");
  return m[1]
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
};

describe("Task-state mirror parity (server ↔ client)", () => {
  // @covers FR-01.01
  it("palette is identical, in order", () => {
    expect(tuple(client, "TASK_STATE_COLORS")).toEqual(tuple(server, "TASK_STATE_COLORS"));
    expect(tuple(server, "TASK_STATE_COLORS")).toEqual([...TASK_STATE_COLORS]);
  });

  // @covers FR-01.01
  it("limits are identical", () => {
    expect(num(client, "MAX_CUSTOM_TASK_STATES")).toBe(MAX_CUSTOM_TASK_STATES);
    expect(num(client, "MAX_TASK_STATE_LABEL")).toBe(MAX_TASK_STATE_LABEL);
  });

  // @covers FR-01.01
  it("TaskStateDef has the same members", () => {
    expect(defShape(client)).toEqual(defShape(server));
  });

  // @covers FR-01.01
  it("the three builtins mirror the three board columns and are locked", () => {
    expect(BUILTIN_TASK_STATES.map((b) => b.column)).toEqual(["backlog", "in_progress", "done"]);
    expect(BUILTIN_TASK_STATES.every((b) => b.builtin === true && b.id.startsWith("builtin-"))).toBe(true);
  });
});
