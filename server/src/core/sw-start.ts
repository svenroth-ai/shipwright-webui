/*
 * sw-start.ts — "New change" of a Shipwright 2.0 project: `sw start` in the
 * project folder, then `sw loop` in the new worktree (core/sw-runner.ts).
 * A refusal of `sw` comes back in its own words and nothing is retried.
 */
import path from "node:path";

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { createSwStartRun, type SwStartRun } from "./sw-runner.js";
import { runSw } from "./sw-status-reader.js";

export const SW_INTENT_MAX_CHARS = 8_000;
const SLUG_MAX_CHARS = 60;

export interface SwStartRequest {
  title: string;
  description: string;
  client: "claude" | "codex";
  mode: "autonomous" | "guided";
}

export function parseSwStartRequest(body: unknown): SwStartRequest | null {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const { title, description = "", client, mode } = b;
  if (typeof title !== "string" || !title.trim() || typeof description !== "string") return null;
  if (client !== "claude" && client !== "codex") return null;
  if (mode !== "autonomous" && mode !== "guided") return null;
  if (title.length + description.length > SW_INTENT_MAX_CHARS) return null;
  return { title: title.trim(), description: description.trim(), client, mode };
}

/** The record ID of a title; empty when the title has no letter or digit. */
export function swChangeId(title: string): string {
  const ascii = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, SLUG_MAX_CHARS).replace(/-+$/, "");
}

/** The sentence given to `sw start`; a leading dash would be read as an option. */
export function swIntent({ title, description }: SwStartRequest): string {
  return (description ? `${title}\n\n${description}` : title).replace(/^[\s-]+/, "");
}

function printedWorktree(stdout: string): string | null {
  for (const line of stdout.split("\n").reverse()) {
    try {
      const { worktree } = JSON.parse(line) as { worktree?: unknown };
      if (typeof worktree === "string" && worktree) return worktree;
    } catch {
      // another line
    }
  }
  return null;
}

/** The change exists, but its run did not start or ended at once. */
export class SwRunFailed extends Error {}

export interface SwStartDeps {
  spawn?: CliChildSpawnFn;
  startRun?: SwStartRun;
  now?: () => number;
}

/** Creates the change and starts its loop; `runFolder` is this project's folder below the data folder. */
export async function startSwChange(
  projectPath: string,
  runFolder: string,
  changeId: string,
  request: SwStartRequest,
  deps: SwStartDeps = {},
): Promise<void> {
  const spawn = deps.spawn ?? defaultCliChildSpawn;
  const stdout = await runSw(
    projectPath,
    ["-m", "sw", "--mode", request.mode, "--client", request.client, "start", changeId, swIntent(request)],
    "start command",
    spawn,
    SW_WRITE_TIMEOUT_MS,
  );
  const worktree = printedWorktree(stdout) ?? (await swChangeFolder(projectPath, changeId, spawn));
  const stamp = new Date((deps.now ?? Date.now)()).toISOString().replace(/[:.]/g, "-");
  const { error } = await (deps.startRun ?? createSwStartRun())({
    worktree,
    folder: path.join(runFolder, changeId, stamp),
    command: process.platform === "win32" ? "python" : "python3",
    args: ["-m", "sw", "loop", changeId],
  });
  if (error) throw new SwRunFailed(`The change "${changeId}" was created, but its run stopped at once: ${error}`);
}
