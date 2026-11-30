/*
 * leadwright-process.ts — the ONE way this server runs a Leadwright process
 * from the configured checkout (assistant-sessions WU B2, brief 5b).
 *
 * Shared by the pre-flight transport (`leadwright-preflight-transport.ts`,
 * `scripts/check-setup.ts --stdin --json`) and the CLI client
 * (`leadwright-cli-client.ts`, `bin/leadwright.mjs <command>`). It owns the
 * process mechanics only — spawn, stdin framing, output cap, wall-clock
 * deadline — and hands back the exit code with the raw output. Interpreting
 * the exit code and the output is the caller's job, so neither caller can
 * silently ignore the exit code again (the pre-B2 transport did, whenever
 * stdout parsed).
 *
 * `windowsHide: true` on every spawn (spike WU S, PR #642): the production
 * server runs detached without a console, so every child without it opened a
 * visible console window on the operator's desktop. Never a shell
 * (`shell: false`), so no argument is ever re-parsed by cmd.exe or sh.
 */
import { spawn as realSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";

export interface LeadwrightProcessOptions {
  /** Injected for tests. */
  spawn?: typeof realSpawn;
  /** Wall-clock deadline for the whole call. Default: 45s. */
  timeoutMs?: number;
  /** Caps collected stdout+stderr bytes; exceeding it kills the child.
   *  Default: 10 MiB. */
  maxOutputBytes?: number;
}

export interface LeadwrightProcessSpec {
  command: string;
  args: string[];
  cwd: string;
  /** Written to the child's stdin, then stdin is closed. Undefined: stdin is
   *  closed at once (a Leadwright command without `--stdin` never reads it). */
  stdinText?: string;
  /** Passed through to spawn for the win32 `.cmd` resolver's needs. */
  windowsVerbatimArguments?: boolean;
  /** The child's whole environment. Undefined: the server's own. */
  env?: NodeJS.ProcessEnv;
}

export type LeadwrightProcessResult =
  | { ran: true; exitCode: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }
  /** `mayHaveRun`: the child was started and then killed (deadline or output
   *  cap), so a write it was asked for may or may not have been applied. */
  | { ran: false; reason: string; mayHaveRun: boolean };

export const DEFAULT_LEADWRIGHT_TIMEOUT_MS = 45_000;
export const DEFAULT_LEADWRIGHT_MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

/** The spawn options every Leadwright child gets. Exported so a test can pin them. */
export function leadwrightSpawnOptions(spec: LeadwrightProcessSpec): SpawnOptions {
  return {
    cwd: spec.cwd,
    stdio: "pipe",
    shell: false,
    windowsHide: true,
    windowsVerbatimArguments: spec.windowsVerbatimArguments,
    ...(spec.env !== undefined ? { env: spec.env } : {}),
  };
}

export function runLeadwrightProcess(
  spec: LeadwrightProcessSpec,
  label: string,
  options: LeadwrightProcessOptions = {},
): Promise<LeadwrightProcessResult> {
  const spawnFn = options.spawn ?? realSpawn;
  const timeoutMs = options.timeoutMs ?? DEFAULT_LEADWRIGHT_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_LEADWRIGHT_MAX_OUTPUT_BYTES;

  return new Promise((resolvePromise) => {
    let settled = false;
    let bytes = 0;
    // Bytes, decoded once on close: a multi-byte UTF-8 character split
    // across two chunks must not turn into U+FFFD.
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];

    function finish(result: LeadwrightProcessResult): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    }

    let child: ChildProcess;
    try {
      child = spawnFn(spec.command, spec.args, leadwrightSpawnOptions(spec));
    } catch (err) {
      resolvePromise({ ran: false, reason: `could not spawn ${label}: ${(err as Error).message}`, mayHaveRun: false });
      return;
    }

    const timer = setTimeout(() => {
      finish({ ran: false, reason: `${label} timed out after ${timeoutMs}ms`, mayHaveRun: true });
      child.kill();
    }, timeoutMs);

    const collect = (sink: "stdout" | "stderr") => (chunk: Buffer) => {
      bytes += chunk.length;
      (sink === "stdout" ? stdout : stderr).push(chunk);
      if (bytes > maxOutputBytes) {
        finish({
          ran: false,
          reason: `${label} produced more output than the configured cap — treated as a runaway process`,
          mayHaveRun: true,
        });
        child.kill();
      }
    };

    child.on("error", (err) => finish({ ran: false, reason: `could not spawn ${label}: ${err.message}`, mayHaveRun: false }));
    // EPIPE etc.: the eventual 'close' (or the deadline) decides the result.
    child.stdin?.on("error", () => {});
    child.stdout?.on("data", collect("stdout"));
    child.stderr?.on("data", collect("stderr"));
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      finish({
        ran: true,
        exitCode: code,
        signal,
        stdout: Buffer.concat(stdout).toString("utf-8"),
        stderr: Buffer.concat(stderr).toString("utf-8"),
      });
    });

    if (spec.stdinText !== undefined) child.stdin?.write(spec.stdinText);
    child.stdin?.end();
  });
}
