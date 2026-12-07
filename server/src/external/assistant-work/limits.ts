/*
 * limits.ts — how many work sessions may start and run (FR-01.82). Counted
 * from the ledger, which every server on the data folder shares.
 *
 * A session of this server holds its slot while its process is here, also on a
 * card already marked Done (the terminal ends a moment later). A session of
 * another server holds it while that server's process id is alive, but not
 * forever: after a crash the id is reused by something else.
 */
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { LedgerEntry } from "./ledger.js";

export const LIMITS = { perAssistantPerDay: 6, running: 2, runningPerProject: 1 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Another server's start that has not finished. */
export const FOREIGN_START_MS = 5 * 60 * 1000;
/** Another server's session; the idle time after which a terminal is reaped. */
const FOREIGN_SESSION_MS = 48 * 60 * 60 * 1000;

export interface LimitDeps {
  owner: { instance: string };
  pidAlive: (pid: number) => boolean;
  inFlight: Set<string>;
  program: (taskId: string) => string | undefined;
  cardDone: (taskId: string) => boolean;
  now: number;
}

function isRunning(entry: LedgerEntry, deps: LimitDeps): boolean {
  if (entry.endedAt !== undefined) return false;
  if (entry.owner.instance !== deps.owner.instance) {
    const age = deps.now - Date.parse(entry.at);
    return !deps.cardDone(entry.taskId) && age < (entry.state === "reserved" ? FOREIGN_START_MS : FOREIGN_SESSION_MS) && deps.pidAlive(entry.owner.pid);
  }
  if (deps.inFlight.has(entry.taskId)) return true;
  const program = deps.program(entry.taskId);
  return program !== undefined && isClaudeProgram(program);
}

/** null when one more session may start, else why not. */
export function limitProblem(entries: LedgerEntry[], assistant: string, folder: string, deps: LimitDeps): string | null {
  if (entries.filter((e) => e.assistant === assistant && Date.parse(e.at) > deps.now - DAY_MS).length >= LIMITS.perAssistantPerDay) {
    return "the assistant's starts for 24 hours are used up";
  }
  const running = entries.filter((e) => isRunning(e, deps));
  if (running.length >= LIMITS.running) return "the most work sessions are running";
  return running.filter((e) => e.project === folder).length >= LIMITS.runningPerProject ? "a work session already runs in this project" : null;
}
