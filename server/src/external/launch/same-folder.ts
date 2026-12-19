/*
 * same-folder.ts - whether two folders are one folder on disk (FR-01.86, review round 3).
 *
 * An action template's `{cd.prefix}` runs the terminal command in the PROJECT folder, the chat child runs in the task's own `cwd`.
 * The chat reproduces a launch only when both are the same real folder; anything unresolvable counts as different (terminal path).
 */
import { realpathSync } from "node:fs";
import path from "node:path";

export function sameRealFolder(a: string, b: string): boolean {
  if (!a || !b) return false;
  try {
    return path.relative(realpathSync.native(a), realpathSync.native(b)) === "";
  } catch {
    return false;
  }
}
