/*
 * chat-command-memory.ts — the last command list Claude gave for a folder (FR-01.86, unit 3b, E-6).
 *
 * In memory only, at most MAX_FOLDERS folders, the oldest dropped first. A second task in the same folder
 * shows the list before its own first answer. The key is built by ONE function for writing and reading:
 * the task's real working directory plus its sorted plugin folders.
 */
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { realCwdOf } from "./chat-checks.js";
import type { CommandSet } from "./chat-commands.js";

export const MAX_FOLDERS = 50;

export function commandKey(task: Pick<ExternalTask, "cwd" | "pluginDirs">): string {
  return JSON.stringify([realCwdOf(task) ?? task.cwd, [...(task.pluginDirs ?? [])].sort()]); // the cwd is its own field: only the plugin folders are sorted
}

export class CommandMemory {
  private readonly byFolder = new Map<string, CommandSet>();

  recall(key: string): CommandSet | undefined {
    return this.byFolder.get(key);
  }

  remember(key: string, set: CommandSet): void {
    this.byFolder.delete(key); // a rewritten key becomes the newest
    this.byFolder.set(key, set);
    while (this.byFolder.size > MAX_FOLDERS) this.byFolder.delete(this.byFolder.keys().next().value as string);
  }
}
