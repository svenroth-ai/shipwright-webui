/*
 * leadwright-cli-client.ts — the ONE client for the Leadwright CLI, the only
 * writer of `<leadsRoot>/leadwright.json` (assistant-sessions WU B2, brief
 * 5b/5c). Every WebUI -> Leadwright write (WU 4A1 and later) goes through
 * `runLeadwrightCli`; a call acting for the operator goes through
 * `runLeadwrightOperatorCli` behind the operator-route guard
 * (`lib/operator-route-guard.ts`).
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json`
 * (contractVersion 1, origin/main; vendored at
 * `../vendor/leadwright/leadwright-cli-contract.json`, drift-checked and
 * pinned by `leadwright-cli-client.contract.test.ts`):
 *   - invocation: `node <checkout>/bin/leadwright.mjs <command> ...`, no
 *     shell, windowsHide on Windows (the bin registers tsx in-process; it is
 *     also what LEADWRIGHT_CLI names inside an assistant's session).
 *   - `--stdin`: ONE JSON object on stdin, ended by end of stdin; the
 *     operator secret is its `operatorSecret` field, never argv or env.
 *   - every reply is JSON with `contractVersion`, `ok`, `command`, and on a
 *     refusal `error: {code, message, current?, ...}`.
 *   - exit codes: ok 0, failed 1, usage 2, validation 3, conflict 4,
 *     denied 5, notFound 6, invalidState 7, busy 8. An unknown code reads as
 *     failed.
 *
 * Exit codes are respected: a reply is believed only when its `ok` agrees
 * with the exit code, and a reply of another contract version is refused
 * (the version is checked on every reply, and once more through the
 * read-only `contract` command before an operator write, since a write by a
 * CLI of another version would already be applied when its reply arrives).
 */
import path from "node:path";

import { runLeadwrightProcess, type LeadwrightProcessOptions } from "./leadwright-process.js";
import { readOperatorSecret, type OperatorSecretDeps } from "./leadwright-operator-secret.js";

export const LEADWRIGHT_CLI_CONTRACT_VERSION = 1;

export const LEADWRIGHT_CLI_EXIT_CODES = {
  ok: 0,
  failed: 1,
  usage: 2,
  validation: 3,
  conflict: 4,
  denied: 5,
  notFound: 6,
  invalidState: 7,
  busy: 8,
} as const;

export type LeadwrightCliExitName = keyof typeof LEADWRIGHT_CLI_EXIT_CODES;

/** The bin every call runs, relative to the configured checkout. */
export function leadwrightCliEntry(checkoutRoot: string): string {
  return path.join(checkoutRoot, "bin", "leadwright.mjs");
}

export interface LeadwrightCliReply {
  contractVersion: number;
  ok: boolean;
  command: string | null;
  error?: { code: string; message: string; current?: Record<string, unknown>; [key: string]: unknown };
  [key: string]: unknown;
}

export type LeadwrightCliOutcome =
  | { kind: "ok"; reply: LeadwrightCliReply }
  | { kind: "refused"; exit: Exclude<LeadwrightCliExitName, "ok">; reply: LeadwrightCliReply }
  | { kind: "not_configured" }
  | { kind: "secret_unavailable"; reason: string; message: string }
  | { kind: "contract_mismatch"; expected: number; actual: unknown }
  | { kind: "transport_failed"; reason: string };

export interface RunLeadwrightCliOptions extends LeadwrightProcessOptions {
  /** Fields of the one stdin object (`record`, `change`, `text`, ...). */
  input?: Record<string, unknown>;
  /** Injected for tests; production uses `process.execPath`. */
  nodePath?: string;
}

const EXIT_NAMES = new Map<number, LeadwrightCliExitName>(
  Object.entries(LEADWRIGHT_CLI_EXIT_CODES).map(([name, code]) => [code, name as LeadwrightCliExitName]),
);

function parseReply(stdout: string): LeadwrightCliReply | null {
  try {
    const value: unknown = JSON.parse(stdout.trim());
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    if (typeof (value as { ok?: unknown }).ok !== "boolean") return null;
    return value as LeadwrightCliReply;
  } catch {
    return null;
  }
}

async function runCli(
  checkoutRoot: string,
  args: string[],
  stdinObject: Record<string, unknown> | undefined,
  options: RunLeadwrightCliOptions,
): Promise<LeadwrightCliOutcome> {
  const command = args.join(" ").slice(0, 80);
  const label = `leadwright ${command}`;
  const run = await runLeadwrightProcess(
    {
      command: options.nodePath ?? process.execPath,
      args: [leadwrightCliEntry(checkoutRoot), ...args, ...(stdinObject !== undefined ? ["--stdin"] : [])],
      cwd: checkoutRoot,
      stdinText: stdinObject !== undefined ? JSON.stringify(stdinObject) : undefined,
    },
    label,
    options,
  );
  if (!run.ran) return { kind: "transport_failed", reason: run.reason };

  const reply = parseReply(run.stdout);
  if (reply === null) {
    const stderr = run.stderr.trim().slice(0, 500);
    return { kind: "transport_failed", reason: `${label} gave no JSON reply (exit ${String(run.exitCode)})${stderr ? `: ${stderr}` : ""}` };
  }
  if (reply.contractVersion !== LEADWRIGHT_CLI_CONTRACT_VERSION) {
    return { kind: "contract_mismatch", expected: LEADWRIGHT_CLI_CONTRACT_VERSION, actual: reply.contractVersion };
  }
  if (run.exitCode === 0) {
    return reply.ok
      ? { kind: "ok", reply }
      : { kind: "transport_failed", reason: `${label} exited 0 with a refusal` };
  }
  if (reply.ok) {
    return { kind: "transport_failed", reason: `${label} exited ${String(run.exitCode)} with a success reply` };
  }
  // An exit code the contract does not document (or a kill) reads as failed.
  const exit = (run.exitCode === null ? undefined : EXIT_NAMES.get(run.exitCode)) ?? "failed";
  return { kind: "refused", exit: exit === "ok" ? "failed" : exit, reply };
}

/** Runs one CLI command from the configured checkout. Fails closed when unset. */
export async function runLeadwrightCli(
  checkoutRoot: string | undefined,
  args: string[],
  options: RunLeadwrightCliOptions = {},
): Promise<LeadwrightCliOutcome> {
  if (!checkoutRoot) return { kind: "not_configured" };
  return runCli(checkoutRoot, args, options.input, options);
}

/** Asks the read-only `contract` command which contract version the CLI speaks. */
export async function checkLeadwrightCliContract(
  checkoutRoot: string | undefined,
  options: RunLeadwrightCliOptions = {},
): Promise<LeadwrightCliOutcome> {
  return runLeadwrightCli(checkoutRoot, ["contract"], { ...options, input: undefined });
}

export interface RunLeadwrightOperatorCliOptions extends RunLeadwrightCliOptions {
  secretDeps?: OperatorSecretDeps;
}

/**
 * An operator action: checks the contract version first (read-only), reads
 * the operator secret fresh from Leadwright's secrets folder, and passes it
 * to the CLI on stdin only. Must run behind the operator-route guard.
 */
export async function runLeadwrightOperatorCli(
  checkoutRoot: string | undefined,
  args: string[],
  options: RunLeadwrightOperatorCliOptions = {},
): Promise<LeadwrightCliOutcome> {
  if (!checkoutRoot) return { kind: "not_configured" };
  const contract = await checkLeadwrightCliContract(checkoutRoot, options);
  if (contract.kind !== "ok") return contract;
  const secret = readOperatorSecret(options.secretDeps);
  if (!secret.ok) return { kind: "secret_unavailable", reason: secret.reason, message: secret.message };
  return runCli(checkoutRoot, args, { ...options.input, operatorSecret: secret.secret }, options);
}

export interface LeadwrightCliHttp {
  status: 200 | 403 | 404 | 409 | 412 | 422 | 500 | 502 | 503;
  body: Record<string, unknown>;
}

function message(reply: LeadwrightCliReply): string {
  return String(reply.error?.message ?? "").slice(0, 500);
}

/** Maps an outcome to the HTTP answer a route gives the browser. */
export function leadwrightCliHttp(outcome: LeadwrightCliOutcome): LeadwrightCliHttp {
  switch (outcome.kind) {
    case "ok":
      return { status: 200, body: outcome.reply };
    case "not_configured":
      return { status: 503, body: { error: "leadwright_not_configured" } };
    case "secret_unavailable":
      return { status: 503, body: { error: "operator_secret_unavailable", reason: outcome.reason, message: outcome.message } };
    case "contract_mismatch":
      return { status: 502, body: { error: "leadwright_contract_mismatch", expected: outcome.expected, actual: outcome.actual } };
    case "transport_failed":
      return { status: 502, body: { error: "leadwright_transport_failed", detail: outcome.reason.slice(0, 500) } };
    case "refused":
      break;
  }
  const { exit, reply } = outcome;
  const msg = message(reply);
  switch (exit) {
    case "conflict":
      return { status: 412, body: { error: "conflict", message: msg, current: reply.error?.current ?? null } };
    case "denied":
      return { status: 403, body: { error: "denied", message: msg } };
    case "validation":
      return { status: 422, body: { error: "validation", message: msg, problems: reply.error?.problems ?? [] } };
    case "notFound":
      return { status: 404, body: { error: "not_found", message: msg } };
    case "invalidState":
      return { status: 409, body: { error: "invalid_state", message: msg } };
    case "busy":
      // Lock contention: the same retryable 409 every multi-writer state file uses (CLAUDE.md DO-NOT #6).
      return { status: 409, body: { error: "busy", message: msg, retryable: true } };
    case "usage":
      return { status: 500, body: { error: "leadwright_usage", message: msg } };
    case "failed":
      return { status: 502, body: { error: "leadwright_failed", message: msg, applied: reply.error?.applied === true } };
  }
}
