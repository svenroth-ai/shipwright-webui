/*
 * Remote Control detection. Truth source is `~/.claude/sessions/<pid>.json`
 * (one file per RUNNING claude process, carrying `sessionId` and — while Remote
 * Control is on — `bridgeSessionId`). A `bridge-session` record in the session
 * JSONL only proves it was enabled ONCE, so it feeds `onceEnabled`, never
 * `active`. Liveness is a signal-0 probe: a stale file from a killed process
 * must not read as "on". Read-only (CLAUDE.md DO-NOT #1).
 */

import { readdir } from "node:fs/promises";
import path from "node:path";

import { claudeProfileRoot } from "../claude-profile.js";

import { readSmallRegularFile } from "./small-file.js";
import type { SessionRemoteControl } from "./types.js";

export const CLAUDE_SESSIONS_DIR = path.join(claudeProfileRoot(), "sessions");

export interface RemoteControlDeps {
  sessionsDir?: string;
  isPidAlive?: (pid: number) => boolean;
}

export function defaultIsPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM = exists but not ours (alive); ESRCH = gone.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The records of `<sessionsDir>` that name this session id; an odd or half-written file is skipped. */
async function sessionRecords(dir: string, sessionUuid: string): Promise<{ rec: Record<string, unknown>; pid: number }[]> {
  const wanted = sessionUuid.toLowerCase();
  const found: { rec: Record<string, unknown>; pid: number }[] = [];
  let files: string[] = [];
  try {
    files = (await readdir(dir)).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return found;
  }
  for (const f of files) {
    let rec: Record<string, unknown>;
    try {
      const text = await readSmallRegularFile(path.join(dir, f), 64 * 1024);
      if (text === null) continue;
      const parsed: unknown = JSON.parse(text);
      // Valid JSON is not necessarily an object (`null`, an array, a number):
      // these files belong to another program, so one odd file must be
      // skipped, never allowed to throw out of the whole session-info read.
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      rec = parsed as Record<string, unknown>;
    } catch {
      continue; // being rewritten / not JSON
    }
    if (typeof rec.sessionId !== "string" || rec.sessionId.toLowerCase() !== wanted) continue;
    found.push({ rec, pid: typeof rec.pid === "number" ? rec.pid : Number(f.replace(/\.json$/, "")) });
  }
  return found;
}

const isLivePid = (pid: number, alive: (pid: number) => boolean): boolean => Number.isInteger(pid) && pid > 0 && alive(pid);

export interface LiveSessionDeps extends RemoteControlDeps {
  /** True when the pid now belongs to another process than the one that registered (`procStart`: the file's own field). */
  isStale?: (pid: number, procStart: string | null) => Promise<boolean>;
}

/**
 * The pid of a live Claude process on this session id, or null (FR-01.86). Interactive and headless (`-p`) processes both
 * register here (probed on CLI 2.1.355); a clean exit removes the file, a hard kill leaves it, hence the pid probe.
 */
export async function liveSessionPid(sessionUuid: string, deps: LiveSessionDeps = {}): Promise<number | null> {
  const alive = deps.isPidAlive ?? defaultIsPidAlive;
  for (const { rec, pid } of await sessionRecords(deps.sessionsDir ?? CLAUDE_SESSIONS_DIR, sessionUuid)) {
    if (!isLivePid(pid, alive)) continue;
    if (await deps.isStale?.(pid, typeof rec.procStart === "string" ? rec.procStart : null)) continue;
    return pid;
  }
  return null;
}

export async function detectRemoteControl(
  sessionUuid: string,
  bridgeSeenInJsonl: boolean,
  deps: RemoteControlDeps = {},
): Promise<SessionRemoteControl> {
  const alive = deps.isPidAlive ?? defaultIsPidAlive;
  let onceEnabled = bridgeSeenInJsonl;
  for (const { rec, pid } of await sessionRecords(deps.sessionsDir ?? CLAUDE_SESSIONS_DIR, sessionUuid)) {
    if (typeof rec.bridgeSessionId === "string" && rec.bridgeSessionId) {
      onceEnabled = true;
      if (isLivePid(pid, alive)) return { active: true, onceEnabled, pid };
    }
  }
  return { active: false, onceEnabled, pid: null };
}
