/*
 * test/leadwright-state-fixture.ts — builds a schema-valid
 * `<leadsRoot>/leadwright.json` for tests (assistant-sessions WU B1).
 * Every test writes into its own temp leadsRoot; nothing here ever touches
 * a real `~/.claude/leads`.
 *
 * Writes go through tmp + rename, the way Leadwright itself writes the file,
 * so a rewrite inside one test gets a fresh inode and the reader's mtime
 * cache sees the change even within one mtime tick.
 */

import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface AssistantFixture {
  rev: number;
  name: string;
  skill: string;
  reports_to: string | null;
  stage?: "watches" | "proposes" | "acts";
  wake: { schedule: string } | { event: Record<string, string> };
  output: { name: string };
  approver?: string;
  budget: { window: "rolling-7d"; usd?: number | null };
  learnings_path: string;
  max_concurrent_tasks: number;
  model: "fast" | "balanced" | "deep";
  status: "active" | "inactive" | "archived";
  statusBeforeArchive?: "active" | "inactive";
  [key: string]: unknown;
}

export function makeAssistant(id: string, overrides: Partial<AssistantFixture> = {}): AssistantFixture {
  return {
    rev: 1,
    name: `${id} assistant`,
    skill: id,
    reports_to: null,
    stage: "watches",
    wake: { schedule: "0 * * * *" },
    output: { name: `${id} output` },
    budget: { window: "rolling-7d" },
    // Relative to the assistant's own folder <leadsRoot>/<id>/, as Leadwright resolves it (WU 10).
    learnings_path: "learnings.md",
    max_concurrent_tasks: 1,
    model: "balanced",
    status: "active",
    ...overrides,
  };
}

export function leadwrightStateDoc(assistants: Record<string, AssistantFixture>): Record<string, unknown> {
  return { schemaVersion: 1, assistants };
}

/** Writes `doc` (or a raw string) to `<leadsRoot>/leadwright.json` via tmp + rename. */
export function writeLeadwrightState(leadsRoot: string, doc: Record<string, unknown> | string): string {
  mkdirSync(leadsRoot, { recursive: true });
  const target = path.join(leadsRoot, "leadwright.json");
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(tmp, typeof doc === "string" ? doc : JSON.stringify(doc, null, 2));
  renameSync(tmp, target);
  return target;
}

/** Convenience: write a state holding exactly these assistants. */
export function writeAssistants(leadsRoot: string, assistants: Record<string, AssistantFixture>): string {
  return writeLeadwrightState(leadsRoot, leadwrightStateDoc(assistants));
}
