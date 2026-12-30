/*
 * sw-runner.ts — starts `python -m sw loop <id>` so that it outlives this server.
 *
 * `sw loop` is the only owner of a run: it holds an OS lock while it works and
 * `sw status` reports it. The server keeps no process handle and no state. A
 * launcher starts the runner detached and exits, so a process-tree kill of the
 * server cannot reach it (as pty-host/host-main.ts does). The runner writes the
 * output of the loop and, at its end, `exit.json` into one folder below the
 * server's data folder; nothing is written into the project.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { buildSpawnEnv } from "../terminal/spawn-env.js";

export const SW_RUN_LOG = "output.log";
export const SW_RUN_EXIT = "exit.json";
/** How long a new run is watched before it counts as started. */
export const SW_RUN_SETTLE_MS = 3_000;
const MAX_REASON = 500;
/** Loop exits that are not a failure to start: delivered, review pending, one step finished. */
const ORDERLY_EXITS = [0, 3, 4];

const RUNNER = `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const [dir, cwd, command, ...args] = process.argv.slice(1);
const log = fs.openSync(dir + "/${SW_RUN_LOG}", "a");
const end = (result) => fs.writeFileSync(dir + "/${SW_RUN_EXIT}", JSON.stringify({ ...result, endedAt: new Date().toISOString() }));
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

function outcome(folder: string): { error: string | null } | null {
  let ended: { code?: number | null; error?: string };
  try {
    ended = JSON.parse(readFileSync(path.join(folder, SW_RUN_EXIT), "utf-8")) as typeof ended;
  } catch {
    return null; // still running, or the file is just being written
  }
  if (typeof ended.code === "number" && ORDERLY_EXITS.includes(ended.code)) return { error: null };
  const log = path.join(folder, SW_RUN_LOG);
  const reason = ended.error ?? (existsSync(log) ? lastReason(readFileSync(log, "utf-8")) : "");
  return { error: reason || `The run ended with exit code ${String(ended.code)}.` };
}

export function createSwStartRun(opts: { settleMs?: number; pollMs?: number; env?: NodeJS.ProcessEnv } = {}): SwStartRun {
  const settleMs = opts.settleMs ?? SW_RUN_SETTLE_MS;
  const pollMs = opts.pollMs ?? 100;
  return async ({ worktree, folder, command, args }) => {
    mkdirSync(folder, { recursive: true });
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
      const ended = outcome(folder);
      if (ended) return ended;
      if (Date.now() >= until) break;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    // The runner opens the log before it starts the loop.
    return existsSync(path.join(folder, SW_RUN_LOG)) ? { error: null } : { error: "The run did not start." };
  };
}
