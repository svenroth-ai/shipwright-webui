/*
 * leadwright-process.ts — the ONE way this server runs a Leadwright process
 * from the configured checkout (assistant-sessions WU B2, brief 5b).
 *
 * Used by the CLI client (`leadwright-cli-client.ts`, `bin/leadwright.mjs
 * <command>`); the pre-flight transport that shared it went with the legacy
 * lead wizard (WU 9A). It owns the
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
 *
 * At the deadline or the output cap the whole process TREE is ended, not
 * just the node CLI (WU 9B, from the 9A review): `skill check` runs
 * `control.py` and the skill's own tests below it, which a plain
 * `child.kill()` left running on Windows while the caller's concurrency slot
 * was already free again. Same mechanism as the other CLI bridges
 * (`cli-child-spawn.ts`): win32 `taskkill /T /F` through an args array, POSIX
 * a process-group signal, which needs the child spawned `detached` there.
 *
 * Known gap, Windows (WU 9B doubt review, WU 14C): `taskkill /T` walks the
 * tree from a LIVE parent. When the node CLI has already exited and a
 * descendant (`control.py`, the skill's own tests) still holds the inherited
 * pipes, the deadline cannot reach it: the parent PID is dead, Node has
 * released the handle, and the PID may belong to an unrelated tree by now, so
 * 14C never runs taskkill for an exited child (win32). It lets go of our end
 * of the pipes instead, so `close` can fire, and the descendant runs on until
 * Leadwright's own timeout ends it. A Job Object would close the gap; Node has
 * none without a native addon. POSIX is unaffected: the group outlives its
 * leader and a live member keeps its id from being reused.
 *
 * So on win32 `onClosed` (the skill-check slot) frees when OUR pipes are released,
 * not when the descendants end: the slot bounds live CLI processes, not the tree
 * below an exited one. A slot freed by the hold cap is the same trade, a leak of
 * the bound rather than a correct release. The same holds on the fallback path: when the
 * deadline's tree kill misses a descendant and only the CLI itself ends, the pipes stay
 * held, `close` does not fire and the slot waits for the hold cap.
 *
 * `onClosed` reports the child's REAL end (its `close`, or a failed spawn),
 * which can be long after the result settled at the deadline: a caller that
 * bounds live processes (the skill-check slots) counts from that, not from
 * the settle.
 */
import { spawn as realSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

import { treeKill as realTreeKill } from "./preview-child-lifecycle.js";

export interface LeadwrightProcessOptions {
  /** Injected for tests. */
  spawn?: typeof realSpawn;
  /** Wall-clock deadline for the whole call. Default: 45s. */
  timeoutMs?: number;
  /** Caps collected stdout+stderr bytes; exceeding it kills the child.
   *  Default: 10 MiB. */
  maxOutputBytes?: number;
  /** Injected for tests: ends the child and its descendants. */
  treeKill?: typeof realTreeKill;
  /** Injected for tests: overrides `process.platform`. */
  platform?: NodeJS.Platform;
  /** Called once when the child is really gone (its `close`, or a spawn that failed), whatever the result said. */
  onClosed?: () => void;
  /** Optional live, bounded diagnostic protocol on complete stderr lines. */
  onStderrLine?: (line: string) => void;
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
/** After the tree kill: if the Leadwright process itself still runs, end it directly (a taskkill that failed). */
export const LEADWRIGHT_KILL_FALLBACK_MS = 2_000;

/** The spawn options every Leadwright child gets. Exported so a test can pin them. */
export function leadwrightSpawnOptions(spec: LeadwrightProcessSpec, platform: NodeJS.Platform = process.platform): SpawnOptions {
  return {
    cwd: spec.cwd,
    stdio: "pipe",
    shell: false,
    windowsHide: true,
    // POSIX: the child leads its own process group, so the tree kill can signal the group (`kill(-pid)`).
    // Never on win32, where taskkill /T walks the tree instead.
    detached: platform !== "win32",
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
  const platform = options.platform ?? process.platform;
  const killTree = options.treeKill ?? realTreeKill;

  return new Promise((resolvePromise) => {
    let settled = false;
    let bytes = 0;
    // Bytes, decoded once on close: a multi-byte UTF-8 character split
    // across two chunks must not turn into U+FFFD.
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const decoder = new StringDecoder("utf8");
    let stderrLine = "";

    let closedReported = false;
    const reportClosed = (): void => {
      if (closedReported) return;
      closedReported = true;
      try {
        options.onClosed?.();
      } catch {
        // a caller's bookkeeping must never change the result
      }
    };

    function finish(result: LeadwrightProcessResult): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    }

    let child: ChildProcess;
    try {
      child = spawnFn(spec.command, spec.args, leadwrightSpawnOptions(spec, platform));
    } catch (err) {
      resolvePromise({ ran: false, reason: `could not spawn ${label}: ${(err as Error).message}`, mayHaveRun: false });
      reportClosed();
      return;
    }

    // At most once (doubt review): a runaway writer crosses the cap on every later chunk, and each
    // win32 tree kill is its own taskkill process. If the tree kill did not end the Leadwright process
    // itself (taskkill started but failed), end that one directly after a grace period, as before 9B.
    let killed = false;
    const endTree = (): void => {
      if (killed) return;
      killed = true;
      if (platform === "win32" && (child.exitCode != null || child.signalCode != null)) {
        // The CLI already exited and something below it holds the pipes: taskkill by a dead PID reaches nothing and could
        // hit a stranger's tree. Let go of our ends so `close` can fire (see the Known gap above).
        for (const stream of [child.stdin, child.stdout, child.stderr]) stream?.destroy();
        return;
      }
      try {
        killTree(child, "SIGKILL", { platform });
      } catch {
        // best-effort: the result is already settled
      }
      const fallback = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill("SIGKILL");
          } catch {
            // already gone
          }
        }
      }, LEADWRIGHT_KILL_FALLBACK_MS);
      fallback.unref?.();
    };

    const timer = setTimeout(() => {
      finish({ ran: false, reason: `${label} timed out after ${timeoutMs}ms`, mayHaveRun: true });
      endTree();
    }, timeoutMs);

    const collect = (sink: "stdout" | "stderr") => (chunk: Buffer) => {
      // Settled (deadline or cap): nothing more is kept, so memory stays bounded while the tree dies.
      if (settled) return;
      bytes += chunk.length;
      (sink === "stdout" ? stdout : stderr).push(chunk);
      if (bytes > maxOutputBytes) {
        finish({
          ran: false,
          reason: `${label} produced more output than the configured cap — treated as a runaway process`,
          mayHaveRun: true,
        });
        endTree();
        return;
      }
      if (sink === "stderr" && options.onStderrLine) {
        const lines = (stderrLine + decoder.write(chunk)).split("\n");
        stderrLine = lines.pop() ?? "";
        for (const line of lines) {
          try { options.onStderrLine(line.replace(/\r$/, "")); } catch { /* observer cannot change the command outcome */ }
        }
      }
    };

    child.on("error", (err) => {
      finish({ ran: false, reason: `could not spawn ${label}: ${err.message}`, mayHaveRun: false });
      // A failed spawn emits no `close`; a runtime error of a started child is followed by one, which reportClosed ignores.
      if (child.pid === undefined) reportClosed();
    });
    // EPIPE etc.: the eventual 'close' (or the deadline) decides the result.
    child.stdin?.on("error", () => {});
    child.stdout?.on("data", collect("stdout"));
    child.stderr?.on("data", collect("stderr"));
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      reportClosed();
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
