/*
 * reminder-due-kept.ts — the last good `due` answer per project, kept in the
 * server's data folder so the first page after a restart does not wait for the
 * reminder CLI. Read once, written behind. An answer that does not pass the
 * contract parser, or was read on another UTC day, is not served.
 */
import { readFileSync } from "node:fs";

import { createKeptStateFile } from "./kept-state-file.js";
import type { ReminderDueResult } from "./reminder-cli-runner.js";
import { parseDueAnswer } from "./reminder-contract.js";

export type ReminderDueOk = Extract<ReminderDueResult, { kind: "ok" }>;

export interface ReminderDueKept {
  load(projectPath: string, day: string): ReminderDueOk | null;
  storeKey(projectPath: string): string | null;
  save(projectPath: string, result: ReminderDueOk, day: string): Promise<void>;
  /** A write through the WebUI: nothing read before it may come back for these. */
  clear(affected: (projectPath: string, storeKey: string | null) => boolean): void;
}

export function createReminderDueKept(file: string, registered?: () => Iterable<string>): ReminderDueKept {
  const answers = new Map<string, { day: string; result: ReminderDueOk }>();
  try {
    for (const [p, day, answer] of JSON.parse(readFileSync(file, "utf-8")) as Array<[string, string, unknown]>) {
      const parsed = parseDueAnswer(JSON.stringify(answer));
      if (parsed.kind === "ok") answers.set(p, { day, result: { kind: "ok", view: parsed.view, storeKey: parsed.storeKey } });
    }
  } catch {
    /* nothing kept yet, or not readable */
  }
  const state = createKeptStateFile(file, () => {
    const keep = registered ? new Set(registered()) : null;
    return JSON.stringify(
      [...answers]
        .filter(([p]) => !keep || keep.has(p))
        .map(([p, { day, result }]) => [p, day, { ...result.view, reminderStore: result.storeKey }]),
    );
  });
  return {
    load(projectPath, day) {
      const kept = answers.get(projectPath);
      return kept?.day === day ? kept.result : null;
    },
    storeKey: (projectPath) => answers.get(projectPath)?.result.storeKey ?? null,
    save(projectPath, result, day) {
      answers.set(projectPath, { day, result });
      return state.save();
    },
    clear(affected) {
      for (const [p, { result }] of answers) if (affected(p, result.storeKey ?? null)) answers.delete(p);
      state.drop();
      void state.save();
    },
  };
}
