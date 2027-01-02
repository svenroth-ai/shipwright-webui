import path from "node:path";
import { lstatSync } from "node:fs";
import { usesHomeLayout } from "./leadwright-home.js";

// The runtime files directly consumed by WebUI. Logical names stay unchanged
// at API and evidence boundaries; only the filesystem location changes.
const assistantRuntime = new Set([
  "audit.jsonl", "beat-register.json", "beats", "last-run.json",
  "lead-question-threads.json", "usage.json", "watcher-answers",
]);
const shared = new Map([
  ["decision_log.md", "decisions/history.md"],
  ["decisions-proposed.md", "decisions/proposed.md"],
  ["decisions-rejected.md", "decisions/rejected.md"],
  [".assistant-chats", "conversations"],
  [".skill-creator", ".creator"],
  [".task-settings", ".runtime/.task-settings"],
]);

/** New layout parents may not redirect reads, writes or locks. Missing folders are left to the original caller. */
function ensureDirectoryChain(root: string, parts: string[]): void {
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    let info;
    try { info = lstatSync(current); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Unsafe Leadwright storage directory.");
  }
}

export function assistantRelative(root: string, id: string, ...parts: string[]): string {
  if (!usesHomeLayout(root)) return path.join(id, ...parts);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error("Invalid Leadwright assistant id.");
  const directories = ["assistants", id, ...(assistantRuntime.has(parts[0] ?? "") ? [".runtime"] : [])];
  ensureDirectoryChain(root, directories);
  return path.join(...directories, ...parts);
}

export function assistantPath(root: string, id: string, ...parts: string[]): string {
  return path.join(root, assistantRelative(root, id, ...parts));
}

export function sharedRelative(root: string, name: string): string {
  if (!usesHomeLayout(root)) return name;
  const mapped = shared.get(name) ?? name;
  const parents = mapped.split("/").slice(0, -1);
  ensureDirectoryChain(root, parents);
  return mapped;
}

export function sharedPath(root: string, name: string, ...parts: string[]): string {
  return path.join(root, sharedRelative(root, name), ...parts);
}
