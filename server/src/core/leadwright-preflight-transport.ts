/*
 * leadwright-preflight-transport.ts — spawns leadwright's
 * `scripts/check-setup.ts --stdin --json` and returns its verdict.
 * (iterate-2026-09-07-leadwright-setup-wizard, W14; exit codes respected
 * since assistant-sessions WU B2).
 *
 * "The transport is a subprocess, not a re-implementation. Never re-type a
 * shape, never compute a verdict here." This module does none of leadwright's
 * validation — it only gets a proposal there and a result back, faithfully.
 *
 * Exit codes (Leadwright origin/main scripts/check-setup.ts: `process.exitCode
 * = result.ok ? 0 : 1`, and exit 1 with a message on stderr for a bad stdin):
 *   - exit 0 with a parseable result whose `ok` is true  -> ranOk:true (green)
 *   - exit 1 with a parseable result whose `ok` is false -> ranOk:true (red)
 *   - a parseable result whose `ok` disagrees with the exit code, any other
 *     exit code, a kill by signal, or no/unparsable output -> ranOk:false.
 * Before WU B2 a parseable stdout was trusted whatever the exit code said.
 *
 * The process mechanics (spawn with windowsHide, stdin, output cap,
 * deadline) live in `leadwright-process.ts`, shared with the CLI client.
 * Resolving `tsx` under the checkout reuses the Windows-safe resolver
 * (core/win32-spawn.ts).
 */
import { spawn as realSpawn } from "node:child_process";
import path from "node:path";

import { leadwrightChildEnv } from "./leadwright-cli-env.js";
import { runLeadwrightProcess } from "./leadwright-process.js";
import { resolveSpawn as realResolveSpawn, type ResolvedSpawn } from "./win32-spawn.js";
import type { PreflightResult, PreflightStdinInput } from "../types/leadwright-preflight.js";

export type LeadwrightTransportResult =
  | { ranOk: true; result: PreflightResult }
  | { ranOk: false; reason: string };

export interface RunLeadwrightPreflightOptions {
  /** Injected for tests. */
  spawn?: typeof realSpawn;
  /** Injected for tests. */
  resolveSpawnFn?: (argv: string[], cwd: string) => ResolvedSpawn | null;
  /** Wall-clock deadline for the ENTIRE call, independent of the CLI's own
   *  30s stdin-read timeout. Default: 45s. */
  timeoutMs?: number;
  /** Caps total collected stdout+stderr bytes. Default: 10 MiB. */
  maxOutputBytes?: number;
  /** The WebUI's leads folder, passed as LEADWRIGHT_LEADS_ROOT (WU 4A1: same child env as the CLI client). */
  leadsRoot?: string;
}

const LABEL = "leadwright check-setup";

function looksLikePreflightResult(value: unknown): value is PreflightResult {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { ok?: unknown }).ok === "boolean" &&
    Array.isArray((value as { findings?: unknown }).findings)
  );
}

export async function runLeadwrightPreflight(
  checkoutRoot: string,
  proposal: PreflightStdinInput,
  options: RunLeadwrightPreflightOptions = {},
): Promise<LeadwrightTransportResult> {
  const resolveSpawnFn = options.resolveSpawnFn ?? realResolveSpawn;
  const argv = [
    path.join(checkoutRoot, "node_modules", ".bin", "tsx"),
    path.join(checkoutRoot, "scripts", "check-setup.ts"),
    "--stdin",
    "--json",
  ];

  const resolved = resolveSpawnFn(argv, checkoutRoot);
  if (resolved === null) {
    return {
      ranOk: false,
      reason: `tsx not found under the configured leadwright checkout (${checkoutRoot}) — check SHIPWRIGHT_LEADWRIGHT_CHECKOUT and that dependencies are installed there`,
    };
  }

  const run = await runLeadwrightProcess(
    {
      command: resolved.command,
      args: resolved.args,
      cwd: checkoutRoot,
      stdinText: JSON.stringify(proposal),
      windowsVerbatimArguments: resolved.windowsVerbatimArguments,
      // Never the server's session identity variables (WU B2 3f-bis review).
      env: leadwrightChildEnv({ leadsRoot: options.leadsRoot }),
    },
    LABEL,
    { spawn: options.spawn, timeoutMs: options.timeoutMs, maxOutputBytes: options.maxOutputBytes },
  );
  if (!run.ran) return { ranOk: false, reason: run.reason };

  const stderr = run.stderr.trim();
  const trimmed = run.stdout.trim();
  if (trimmed === "") {
    return { ranOk: false, reason: stderr || `${LABEL} produced no output (exit ${String(run.exitCode)})` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ranOk: false, reason: stderr || `${LABEL} produced unparsable output: ${trimmed.slice(0, 500)}` };
  }
  if (!looksLikePreflightResult(parsed)) {
    return { ranOk: false, reason: `${LABEL} produced output that does not match the published PreflightResult shape` };
  }
  const expectedExit = parsed.ok ? 0 : 1;
  if (run.exitCode !== expectedExit) {
    const how = run.exitCode === null ? `was killed (${String(run.signal)})` : `exited ${run.exitCode}`;
    return {
      ranOk: false,
      reason: `${LABEL} ${how} with a ${parsed.ok ? "green" : "red"} verdict; expected exit ${expectedExit}${stderr ? `: ${stderr.slice(0, 500)}` : ""}`,
    };
  }
  return { ranOk: true, result: parsed };
}
