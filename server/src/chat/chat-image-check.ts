/*
 * chat-image-check.ts — may this path be attached to a message (FR-01.86, E-20, DO-NOT #10).
 * Realpath plus relative against the REAL pastes folder (never a prefix test), and the
 * target must be a regular file: not the folder itself, not a subfolder.
 */
import { realpathSync, statSync } from "node:fs";
import path from "node:path";

import { realPathGuard } from "../core/path-guard.js";
import type { ChatDeps } from "./chat-deps.js";

/** `imageInPastes` against the pastes folder of the task, false for an unknown task. */
export function taskImageOk(deps: Pick<ChatDeps, "getTask" | "pastesDir">, taskId: string, p: string): boolean {
  const task = deps.getTask(taskId);
  return task !== undefined && imageInPastes(deps.pastesDir(task).dir, p);
}

/** The resolved path of `p` when it lies inside the REAL pastes folder (and is not the folder itself), else null. Resolved once: a reader opens exactly this path and checks the file on its own handle. */
export function resolveInPastes(pastesDir: string, p: string): string | null {
  if (!path.isAbsolute(p) || p.includes("\0")) return null;
  try {
    const guard = realPathGuard(pastesDir, p);
    return guard.ok && guard.absolute !== realpathSync(pastesDir) ? guard.absolute : null;
  } catch {
    return null;
  }
}

export function imageInPastes(pastesDir: string, p: string): boolean {
  const resolved = resolveInPastes(pastesDir, p);
  try {
    return resolved !== null && statSync(resolved).isFile();
  } catch {
    return false;
  }
}
