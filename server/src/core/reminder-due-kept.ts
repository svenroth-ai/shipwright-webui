/*
 * reminder-due-kept.ts — the last good `due` answer per project, kept in the
 * server's data folder so the first page after a restart does not wait for the
 * reminder CLI. Read once, written behind; a file that does not fit is ignored.
 */
import { readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";

import type { ReminderDueResult } from "./reminder-cli-runner.js";

export type ReminderDueOk = Extract<ReminderDueResult, { kind: "ok" }>;

export interface ReminderDueKept {
  load(projectPath: string): ReminderDueOk | null;
  save(projectPath: string, result: ReminderDueOk): void;
  /** A write through the WebUI: nothing read before it may come back. */
  clear(): void;
}

export function createReminderDueKept(file: string): ReminderDueKept {
  const answers = new Map<string, ReminderDueOk>();
  try {
    for (const [p, result] of JSON.parse(readFileSync(file, "utf-8")) as Array<[string, ReminderDueOk]>) {
      if (result?.kind === "ok" && Array.isArray(result.view?.items)) answers.set(p, result);
    }
  } catch {
    /* nothing kept yet, or not readable */
  }
  let written = "";
  return {
    load: (projectPath) => answers.get(projectPath) ?? null,
    save(projectPath, result) {
      answers.set(projectPath, result);
      const next = JSON.stringify([...answers]);
      if (next === written) return;
      written = next;
      void writeFile(file, next, { mode: 0o600 }).catch(() => (written = ""));
    },
    clear() {
      answers.clear();
      written = "";
      rmSync(file, { force: true });
    },
  };
}
