/*
 * sw-capabilities.ts — what a Shipwright 2.0 core can do, by the identifiers of `capabilities` in its status
 * (`sw status --json`). An identifier, never a sentence. The core asked is the one that will act:
 * `start-fix` the project's (`sw start` runs there), the `runner-…` ones the one in the change's working copy
 * (its `sw loop` reads the runner's lines).
 */
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import {
  getSharedSwStatusReader, parseSwStatus, runSwStatus,
  type SwStatusFreshness, type SwStatusPeek, type SwStatusRefresher,
} from "./sw-status-reader.js";

export type SwCapability = "start-fix" | "runner-outcome-models" | "runner-model-lines" | "runner-stop-now";

export type SwCapabilitySource = SwStatusPeek & SwStatusFreshness & SwStatusRefresher;

const lists = (listed: unknown, capability: SwCapability): boolean => Array.isArray(listed) && listed.includes(capability);

/**
 * Whether the status the reader holds now lists it; starts no read. A status kept from before the server start or
 * older than a failed read confirms nothing: the core may have changed since.
 */
function confirmed(reader: SwCapabilitySource, projectPath: string, capability: SwCapability): boolean {
  return !reader.kept(projectPath) && lists(reader.known(projectPath).status?.capabilities, capability);
}

/**
 * For a write that must not happen without it: no `sw` call where the held status confirms it, else the project is
 * read once and asked again. `error` is why that read failed.
 */
export async function swRequireCapability(
  projectPath: string,
  capability: SwCapability,
  reader: SwCapabilitySource = getSharedSwStatusReader(),
): Promise<{ listed: boolean; error: string | null }> {
  if (confirmed(reader, projectPath, capability)) return { listed: true, error: null };
  await reader.refresh(projectPath);
  return { listed: confirmed(reader, projectPath, capability), error: reader.known(projectPath).error };
}

/** A step waits at most this long for its working copy's status; a large project takes some 15 to 25 seconds. */
export const SW_WORKTREE_STATUS_TIMEOUT_MS = 90_000;

/** One read per working copy and HEAD: a sync with main moves HEAD, and the core's code with it. */
const worktreeReads = new Map<string, { head: string; capabilities: Promise<unknown> }>();

/** What the core of a working copy listed when it was last read. */
const lastListed = new Map<string, unknown>();

/**
 * Whether the last read of this working copy listed it; false while none has ended. Starts no read and never
 * waits. A core moves forward with its working copy, so what an earlier HEAD listed still stands while the next
 * read runs.
 */
export function swWorktreeKnows(worktree: string, capability: SwCapability): boolean {
  return lists(lastListed.get(worktree), capability);
}

/** Reads a working copy's core once, where nothing is known of it yet; the answer is for `swWorktreeKnows`. */
export function swWarmWorktreeCapabilities(worktree: string): void {
  if (!lastListed.has(worktree)) void swWorktreeCapabilities(worktree);
}

/**
 * What the core in this working copy lists. Read with that core (`sw status --json` there); anything that cannot be
 * read lists nothing.
 */
export async function swWorktreeCapabilities(
  worktree: string,
  spawn: CliChildSpawnFn = defaultCliChildSpawn,
  timeoutMs = SW_WORKTREE_STATUS_TIMEOUT_MS,
): Promise<(capability: SwCapability) => boolean> {
  const read = await readWorktree(worktree, spawn, timeoutMs);
  return read ? (capability) => lists(read.listed, capability) : () => false;
}

/** What the core in this working copy lists now; null where that could not be read. */
async function readWorktree(worktree: string, spawn: CliChildSpawnFn, timeoutMs: number): Promise<{ listed: unknown } | null> {
  try {
    const started = Date.now(); // one bound for git and the status together
    const git = await spawn("git", ["rev-parse", "HEAD"], { cwd: worktree, timeoutMs, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
    const head = git.code === 0 && !git.spawnError ? git.stdout.trim() : "";
    if (!head) return null;
    let read = worktreeReads.get(worktree);
    if (read?.head !== head) {
      const left = Math.max(1, timeoutMs - (Date.now() - started));
      const capabilities = runSwStatus(worktree, spawn, left).then((out): unknown => parseSwStatus(out).capabilities);
      read = { head, capabilities };
      worktreeReads.set(worktree, read);
      // A failed read is tried again at the next step.
      capabilities.catch(() => { if (worktreeReads.get(worktree)?.capabilities === capabilities) worktreeReads.delete(worktree); });
    }
    const listed = await read.capabilities;
    lastListed.set(worktree, listed);
    return { listed };
  } catch {
    return null;
  }
}

/**
 * What the core of a step's working copy takes of the models that ran; null: unknown, because the read failed. A read
 * that fails takes nothing back: a list in the outcome that an earlier one listed still stands.
 */
export async function swStepModelCapabilities(
  worktree: string,
  spawn: CliChildSpawnFn = defaultCliChildSpawn,
): Promise<{ outcomeModels: boolean; modelLines: boolean } | null> {
  const read = await readWorktree(worktree, spawn, SW_WORKTREE_STATUS_TIMEOUT_MS);
  if (!read && !swWorktreeKnows(worktree, "runner-outcome-models")) return null;
  return { outcomeModels: swWorktreeKnows(worktree, "runner-outcome-models"), modelLines: swWorktreeKnows(worktree, "runner-model-lines") };
}

/**
 * Both, where the last read of this working copy listed both; else null, and the step waits for the read above.
 * Never waits: a step moves HEAD, so its next read takes many seconds, in which the client may already switch.
 */
export function swKnownStepModelCapabilities(worktree: string): { outcomeModels: true; modelLines: true } | null {
  const both = swWorktreeKnows(worktree, "runner-outcome-models") && swWorktreeKnows(worktree, "runner-model-lines");
  return both ? { outcomeModels: true, modelLines: true } : null;
}
