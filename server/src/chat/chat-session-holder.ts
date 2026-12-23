/*
 * chat-session-holder.ts — whether a live process holds a task's session (FR-01.86): this server's own terminal of the
 * task, or a Claude registered on the session id (core/session-info/remote-control.ts). A quiet session file proves
 * nothing: a Claude in a long step, or waiting at a permission prompt, writes nothing. The chat's own child is no
 * holder: whether a turn runs in it, the session knows. (It is a native claude.exe, so it registers under its own pid.)
 */
import { processStartTime } from "../core/process-start-time.js";
import { liveSessionPid } from "../core/session-info/remote-control.js";
import type { ChatDeps } from "./chat-deps.js";

export interface HolderProbes {
  /** The pid of a live Claude process registered on the session id, else null; `isStale` drops a registration whose pid was reused. */
  sessionHolder(sessionUuid: string, isStale: (pid: number, procStart: string | null) => Promise<boolean>): Promise<number | null>;
  processStart(pid: number): Promise<string | null>;
  /** The registration's own `procStart` is in the same format as `processStart` (confirmed on Windows, CLI 2.1.355). */
  fileStartComparable: boolean;
}

export const realHolderProbes: HolderProbes = {
  sessionHolder: (uuid, isStale) => liveSessionPid(uuid, { isStale }),
  processStart: processStartTime,
  fileStartComparable: process.platform === "win32",
};

/** The registration's and Windows' start time: 100 ns since 1601. */
export const FILETIME = /^\d{17,19}$/;

/** A registration is stale only when its OWN time shows that the process now under this pid began later. */
export async function pidReused(probes: Pick<HolderProbes, "processStart" | "fileStartComparable">, pid: number, registered: string | null): Promise<boolean> {
  if (!probes.fileStartComparable || registered === null) return false;
  const current = await probes.processStart(pid);
  return current !== null && FILETIME.test(current) && FILETIME.test(registered) && BigInt(current) > BigInt(registered);
}

/**
 * True when a live process holds the session, or when the probe fails. Accepted narrow window: the registry read skips
 * a registration it cannot read (unreadable, half written) and then reports not held.
 */
export function sessionHeldProbe(pty: ChatDeps["pty"], probes: HolderProbes = realHolderProbes): ChatDeps["sessionHeld"] {
  return async (taskId, sessionUuid, ownPid) => {
    if (pty.has(taskId) || pty.stoppingSince(taskId) !== null) return true;
    try {
      return (await probes.sessionHolder(sessionUuid, async (pid, registered) => pid === ownPid || pidReused(probes, pid, registered))) !== null; // skipped like a stale one: another may follow
    } catch {
      return true;
    }
  };
}
