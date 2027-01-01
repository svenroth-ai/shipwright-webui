/*
 * sw-runner.ts — starts `python -m sw loop <id>` so that it outlives this server.
 *
 * `sw loop` is the only owner of a run: it holds an OS lock while it works and
 * `sw status` reports it. The server keeps no process handle and no state. A
 * launcher (core/sw-runner-main.mjs) starts the runner detached and exits, so a process-tree kill of the
 * server cannot reach it (as pty-host/host-main.ts does). The runner writes the
 * output of the loop and, at its end, `exit.json` into one folder below the
 * server's data folder; nothing is written into the project. Folders and files
 * are the owner's only (0700/0600), and the log is emptied when it grows past
 * 256 KB, as the terminal host's host.log is.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildSpawnEnv } from "../terminal/spawn-env.js";
import { swRunOutcome } from "./sw-last-run.js";
import { NO_CWD_LOOKUP } from "./sw-python.js";
import { SW_TURN_ENV } from "./sw-turn-grants.js";

export const SW_RUN_LOG = "output.log";
export const SW_RUN_EXIT = "exit.json";
/** How long a new run is watched before it counts as started. */
export const SW_RUN_SETTLE_MS = 3_000;
export const SW_RUN_LOG_MAX_BYTES = 256 * 1024;
/** Written beside the log once it was emptied (`sw-runner-main.mjs`). */
export const SW_RUN_EMPTIED = "emptied";
/** Loop exits that are not a failure to start: delivered, review pending, one step finished. */
export const ORDERLY_EXITS = [0, 3, 4];
/**
 * `sw loop` ended because Shipwright's own code changed. The runner starts an autonomous change's loop again; in
 * guided mode one step was done and control goes back, so it counts as exit 4 (`sw-runner-main.mjs`, FR-01.11).
 */
export const SW_RESTART_EXIT = 6;
/** Tells the runner the change's mode; anything but "autonomous" is never started again. */
const SW_LOOP_MODE_ENV = "SHIPWRIGHT_SW_LOOP_MODE";

const RUNNER_MAIN = fileURLToPath(new URL("./sw-runner-main.mjs", import.meta.url));

export interface SwRunRequest {
  /** The worktree of the change. */
  worktree: string;
  /** A folder of this run, below the server's data folder. */
  folder: string;
  command: string;
  args: string[];
  /** Added to the environment of this run only (never the command line): the turn port (sw-turn-grants.ts). */
  env?: Record<string, string>;
  /** The change's mode as `sw status` says it (a loop only). */
  mode?: string | null;
}

/** Resolves once the run works, else with why it did not. */
export type SwStartRun = (request: SwRunRequest) => Promise<{ error: string | null }>;

export function runEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return buildSpawnEnv(base as Record<string, string | undefined>, {
    // A turn port of another loop (a server started from inside one) is never passed on.
    ...Object.fromEntries(Object.values(SW_TURN_ENV).map((name) => [name, undefined])),
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
    GIT_TERMINAL_PROMPT: "0",
    ...NO_CWD_LOOKUP,
  });
}

export function createSwStartRun(opts: { settleMs?: number; pollMs?: number; env?: NodeJS.ProcessEnv } = {}): SwStartRun {
  const settleMs = opts.settleMs ?? SW_RUN_SETTLE_MS;
  const pollMs = opts.pollMs ?? 100;
  return async ({ worktree, folder, command, args, env, mode }) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const launcher = spawn(process.execPath, [RUNNER_MAIN, "launch", folder, worktree, command, ...args], {
      env: { ...runEnvironment(opts.env ?? process.env), ...env, [SW_LOOP_MODE_ENV]: mode === "autonomous" ? mode : "guided" },
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    let failed: string | null = null;
    launcher.on("error", (error) => (failed = error.message));
    launcher.unref();
    const until = Date.now() + settleMs;
    for (;;) {
      if (failed) return { error: failed };
      const ended = swRunOutcome(folder);
      if (ended) return { error: ended.error };
      if (Date.now() >= until) break;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    // The runner opens the log before it starts the loop.
    return existsSync(path.join(folder, SW_RUN_LOG)) ? { error: null } : { error: "The run did not start." };
  };
}
