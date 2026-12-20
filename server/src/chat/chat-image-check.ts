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

export function imageInPastes(pastesDir: string, p: string): boolean {
  if (!path.isAbsolute(p) || p.includes("\0")) return false;
  try {
    const guard = realPathGuard(pastesDir, p);
    return guard.ok && guard.absolute !== realpathSync(pastesDir) && statSync(guard.absolute).isFile();
  } catch {
    return false;
  }
}
