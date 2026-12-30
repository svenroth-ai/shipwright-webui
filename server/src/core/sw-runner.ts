/*
 * sw-runner.ts — starts `python -m sw loop <id>` so that it outlives this server.
 *
 * `sw loop` is the only owner of a run: it holds an OS lock while it works and
 * `sw status` reports it. The server keeps no process handle and no state. A
 * launcher starts the runner detached and exits, so a process-tree kill of the
 * server cannot reach it (as pty-host/host-main.ts does). The runner writes the
 * output of the loop and, at its end, `exit.json` into one folder below the
 * server's data folder; nothing is written into the project. Folders and files
 * are the owner's only (0700/0600), and the log is emptied when it grows past
 * 256 KB, as the terminal host's host.log is.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

import { buildSpawnEnv } from "../terminal/spawn-env.js";
import { swRunOutcome } from "./sw-last-run.js";

export const SW_RUN_LOG = "output.log";
export const SW_RUN_EXIT = "exit.json";
/** How long a new run is watched before it counts as started. */
export const SW_RUN_SETTLE_MS = 3_000;
export const SW_RUN_LOG_MAX_BYTES = 256 * 1024;
const MAX_REASON = 500;
/** Loop exits that are not a failure to start: delivered, review pending, one step finished. */
export const ORDERLY_EXITS = [0, 3, 4];

const RUNNER = `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const [dir, cwd, command, ...args] = process.argv.slice(1);
const file = dir + "/${SW_RUN_LOG}";
const log = fs.openSync(file, "a", 0o600);
// The loop appends on its own handle; after the file is emptied it goes on at the new end.
const cap = () => { try { if (fs.statSync(file).size > ${SW_RUN_LOG_MAX_BYTES}) fs.truncateSync(file, 0); } catch {} };
setInterval(cap, 1000).unref();
const end = (result) => fs.writeFileSync(dir + "/${SW_RUN_EXIT}", JSON.stringify({ ...result, endedAt: new Date().toISOString() }), { mode: 0o600 });
const child = spawn(command, args, { cwd, stdio: ["ignore", log, log], windowsHide: true });
child.on("error", (error) => end({ code: null, error: error.message }));
child.on("exit", (code) => end({ code }));
`;

const LAUNCHER = `
const { spawn } = require("node:child_process");
const [runner, ...args] = process.argv.slice(1);
spawn(process.execPath, ["-e", runner, "--", ...args], { detached: true, stdio: "ignore", windowsHide: true }).unref();
`;

export interface SwRunRequest {
  /** The worktree of the change. */
  worktree: string;
  /** A folder of this run, below the server's data folder. */
  folder: string;
  command: string;
  args: string[];
}

/** Resolves once the run works, else with why it did not. */
export type SwStartRun = (request: SwRunRequest) => Promise<{ error: string | null }>;

export function runEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return buildSpawnEnv(base as Record<string, string | undefined>, {
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
    GIT_TERMINAL_PROMPT: "0",
  });
}

/** The `reason` of the last report `sw` printed, else its last line. */
export function lastReason(output: string): string {
  const last = output.trim().split("\n").pop()?.trim() ?? "";
  try {
    const reason = (JSON.parse(last) as { reason?: unknown }).reason;
    if (typeof reason === "string") return reason.slice(0, MAX_REASON);
  } catch {
    // not a report: the line itself
  }
  return last.slice(0, MAX_REASON);
}

export function createSwStartRun(opts: { settleMs?: number; pollMs?: number; env?: NodeJS.ProcessEnv } = {}): SwStartRun {
  const settleMs = opts.settleMs ?? SW_RUN_SETTLE_MS;
  const pollMs = opts.pollMs ?? 100;
  return async ({ worktree, folder, command, args }) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const launcher = spawn(process.execPath, ["-e", LAUNCHER, "--", RUNNER, folder, worktree, command, ...args], {
      env: runEnvironment(opts.env ?? process.env),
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
