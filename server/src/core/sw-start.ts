/*
 * sw-start.ts — "New change" of a Shipwright 2.0 project: `sw start` in the
 * project folder, then `sw loop` in the new worktree (core/sw-runner.ts).
 * A refusal of `sw` comes back in its own words and nothing is retried.
 */
import path from "node:path";

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { createSwStartRun, type SwStartRun } from "./sw-runner.js";
import { swPython } from "./sw-python.js";
import { swTurnGrants } from "./sw-turn-grants.js";
import { runSw, SW_STATUS_TIMEOUT_MS } from "./sw-status-reader.js";

export const SW_INTENT_MAX_CHARS = 8_000;
const SLUG_MAX_CHARS = 60;
/** What a core that takes `--fix` answers to it on a command that only reads; an older one ignores the option. */
const FIX_KNOWN = "Use --fix only with sw start";

export interface SwStartRequest {
  title: string;
  description: string;
  client: "claude" | "codex";
  mode: "autonomous" | "guided";
  /** A defect repair: `sw start --fix`. */
  fix?: boolean;
}

export function parseSwStartRequest(body: unknown): SwStartRequest | null {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const { title, description = "", client, mode, fix = false } = b;
  if (typeof fix !== "boolean") return null;
  if (typeof title !== "string" || !title.trim() || typeof description !== "string") return null;
  if (client !== "claude" && client !== "codex") return null;
  if (mode !== "autonomous" && mode !== "guided") return null;
  if (title.length + description.length > SW_INTENT_MAX_CHARS) return null;
  return { title: title.trim(), description: description.trim(), client, mode, ...(fix ? { fix } : {}) };
}

/** The record ID of a title; empty when the title has no letter or digit. */
export function swChangeId(title: string): string {
  const ascii = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, SLUG_MAX_CHARS).replace(/-+$/, "");
}

/** The sentence given to `sw start`, after `--` so that a leading dash is not read as an option. */
export function swIntent({ title, description }: SwStartRequest): string {
  return description ? `${title}\n\n${description}` : title;
}

const swStartArgs = (changeId: string, request: SwStartRequest): string[] => [
  "-m", "sw", "--mode", request.mode, "--client", request.client, "start", ...(request.fix ? ["--fix"] : []), changeId, "--", swIntent(request),
];

/*
 * An older core does not refuse `sw start --fix`: it starts an ordinary change with "--fix" in its intent. So it is
 * asked first, with a command that writes nothing, and only its exact sentence lets the start through.
 */
async function requireFixOption(projectPath: string, spawn: CliChildSpawnFn): Promise<void> {
  const answer = await runSw(projectPath, ["-m", "sw", "--fix", "status", "--json"], "status command", spawn, SW_STATUS_TIMEOUT_MS)
    .then(() => "", (err: unknown) => (err instanceof Error ? err.message : String(err)));
  if (answer === FIX_KNOWN) return;
  const said = answer ? ` sw answered: ${answer}` : "";
  throw new Error(`Nothing was started: Shipwright 2.0 of this project did not confirm that it takes "Bug fix".${said}`);
}

/** The command "New change" runs, as text: built from the same argument array. */
export function swStartPreview(body: unknown): string {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const title = typeof b.title === "string" ? b.title.trim().slice(0, SW_INTENT_MAX_CHARS) : "";
  const request: SwStartRequest = {
    title: title || "<title>",
    description: typeof b.description === "string" ? b.description.trim().slice(0, SW_INTENT_MAX_CHARS) : "",
    client: b.client === "codex" ? "codex" : "claude",
    mode: b.mode === "autonomous" ? "autonomous" : "guided",
    ...(b.fix === true ? { fix: true } : {}),
  };
  const args = swStartArgs(swChangeId(title) || "<id>", request);
  const shown = args.map((arg, i) => (i === args.length - 1 || /[\s"]/.test(arg) ? JSON.stringify(arg) : arg));
  return `python ${shown.join(" ")}`;
}

/** The change exists, but its run did not start or ended at once. */
export class SwRunFailed extends Error {}

/** `sw start` was cut off: a branch or working copy may exist, so this is not a refusal. */
export class SwStartUnknown extends Error {}

export const swRunAgain = (changeId: string): string => `Run it again in its working copy with: python -m sw loop ${changeId}`;

export interface SwStartDeps {
  spawn?: CliChildSpawnFn;
  startRun?: SwStartRun;
  now?: () => number;
}

/** Creates the change and starts its loop; `runFolder` holds the runs of this change (core/sw-last-run.ts). */
export async function startSwChange(
  projectPath: string,
  runFolder: string,
  changeId: string,
  request: SwStartRequest,
  deps: SwStartDeps = {},
): Promise<void> {
  const spawn = deps.spawn ?? defaultCliChildSpawn;
  if (request.fix) await requireFixOption(projectPath, spawn);
  let cutOff = false;
  const watched: CliChildSpawnFn = async (...args) => {
    const result = await spawn(...args);
    cutOff = result.spawnError === "timeout";
    return result;
  };
  try {
    await runSw(
      projectPath,
      swStartArgs(changeId, request),
      "start command",
      watched,
      SW_WRITE_TIMEOUT_MS,
    );
  } catch (err) {
    if (!cutOff) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    throw new SwStartUnknown(`${reason} It is not known what was recorded; check the change before starting it again.`);
  }
  let error: string | null;
  try {
    const worktree = await swChangeFolder(projectPath, changeId, spawn);
    if (worktree === projectPath) throw new Error("Its working copy was not found.");
    ({ error } = await runSwLoop(worktree, runFolder, changeId, request.mode, deps));
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  if (error) throw new SwRunFailed(`The change "${changeId}" was created, but its run stopped at once: ${error}\n${swRunAgain(changeId)}`);
}

/** Starts `sw loop` for a change in its worktree, detached; resolves with why it did not work. */
export async function runSwLoop(worktree: string, runFolder: string, changeId: string, mode: string | null | undefined, deps: SwStartDeps = {}): Promise<{ error: string | null }> {
  const stamp = new Date((deps.now ?? Date.now)()).toISOString().replace(/[:.]/g, "-");
  const folder = path.join(runFolder, stamp);
  const python = swPython.path(worktree);
  if (!python) return { error: swPython.refusal(worktree) };
  const env = swTurnGrants.forRun(changeId, worktree, folder);
  const result = await (deps.startRun ?? createSwStartRun())({
    worktree,
    folder,
    command: python,
    args: ["-m", "sw", "loop", changeId],
    mode,
    ...(env ? { env } : {}),
  });
  if (result.error) swTurnGrants.revoke(folder);
  return result;
}
