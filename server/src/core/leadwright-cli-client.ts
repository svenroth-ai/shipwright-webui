/*
 * leadwright-cli-client.ts — the ONE client for the Leadwright CLI, the only
 * writer of `<leadsRoot>/leadwright.json` (assistant-sessions WU B2, brief
 * 5b/5c). Every WebUI -> Leadwright write (WU 4A1 and later) goes through
 * `runLeadwrightCli`; a call acting for the operator goes through
 * `runLeadwrightOperatorCli` behind the operator-route guard
 * (`lib/operator-route-guard.ts`).
 *
 * Contract: Leadwright `schemas/leadwright-cli-contract.json` v1 (vendored,
 * drift-checked, pinned by `leadwright-cli-client.contract.test.ts`):
 * `node <checkout>/bin/leadwright.mjs <command>`, no shell, windowsHide;
 * `--stdin` = ONE JSON object (the operator secret is its `operatorSecret`
 * field, never argv or env); JSON replies; exit codes ok 0 .. busy 8.
 *
 * Exit codes are respected: a reply is believed only when its `ok` agrees
 * with the exit code and its `error.code` names that same exit (an unknown
 * or disagreeing code reads as failed, per the contract's evolution rule),
 * and a reply of another contract version is refused. The version is
 * checked on every reply, and once more through the read-only `contract`
 * command (plus `secretsContractVersion` 2) before an operator call, since a
 * write by a CLI of another version would already be applied when its reply
 * arrives. WU 4A1+: run that check before any other write command too.
 *
 * Child env: `leadsRoot` becomes LEADWRIGHT_LEADS_ROOT; the session identity
 * variables are dropped on every spawn (`leadwrightChildEnv`).
 * The browser never sees stderr, a process reason or the secret (scrubbed);
 * a successful reply is returned whole, and the consuming route projects
 * the fields it shows (WU 4A1+, e.g. never `env` of `task-launch-spec`).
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
  /** `outcomeUnknown`: the child ran but gave no usable reply (killed at the
   *  deadline or output cap, or no JSON), so a write may have been applied:
   *  re-read before retrying. */
  | { kind: "transport_failed"; reason: string; outcomeUnknown: boolean };

export interface RunLeadwrightCliOptions extends LeadwrightProcessOptions {
  /** Fields of the one stdin object (`record`, `change`, `text`, ...). */
  input?: Record<string, unknown>;
  /** Injected for tests; production uses `process.execPath`. */
  nodePath?: string;
  /** The WebUI's leads folder (`config.leadsRoot`); passed to the child as
   *  LEADWRIGHT_LEADS_ROOT. */
  leadsRoot?: string;
}

const SESSION_IDENTITY_VARS = ["LEADWRIGHT_TASK_ID", "LEADWRIGHT_ASSISTANT", "LEADWRIGHT_CONFIG"] as const;

/** The server's env minus the session identity (the WebUI is never an assistant), plus the leads folder. */
export function leadwrightChildEnv(options: { leadsRoot?: string }, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  if (options.leadsRoot !== undefined) env.LEADWRIGHT_LEADS_ROOT = options.leadsRoot;
  for (const name of SESSION_IDENTITY_VARS) delete env[name];
  return env;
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

/** The contract's `error.code` spelling for each refusal exit. */
const ERROR_CODE_EXIT: Record<string, LeadwrightCliExitName | undefined> = {
  failed: "failed",
  usage: "usage",
  validation: "validation",
  conflict: "conflict",
  denied: "denied",
  "not-found": "notFound",
  "invalid-state": "invalidState",
  busy: "busy",
};

function errorCode(reply: LeadwrightCliReply): string | undefined {
  const error: unknown = reply.error;
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

async function runCli(
  checkoutRoot: string,
  args: string[],
  stdinObject: Record<string, unknown> | undefined,
  options: RunLeadwrightCliOptions,
  secret?: string,
): Promise<LeadwrightCliOutcome> {
  const command = args.join(" ").slice(0, 80);
  const label = `leadwright ${command}`;
  const run = await runLeadwrightProcess(
    {
      command: options.nodePath ?? process.execPath,
      args: [leadwrightCliEntry(checkoutRoot), ...args, ...(stdinObject !== undefined ? ["--stdin"] : [])],
      cwd: checkoutRoot,
      stdinText: stdinObject !== undefined ? JSON.stringify(stdinObject) : undefined,
      env: leadwrightChildEnv(options),
    },
    label,
    options,
  );
  if (!run.ran) return { kind: "transport_failed", reason: run.reason, outcomeUnknown: run.mayHaveRun };

  const reply = parseReply(run.stdout);
  if (reply === null) {
    // Scrub before cutting, so no part of the secret survives the cut.
    const stderr = (secret ? run.stderr.split(secret).join("[operator secret]") : run.stderr).trim().slice(0, 500);
    return {
      kind: "transport_failed",
      reason: `${label} gave no JSON reply (exit ${String(run.exitCode)})${stderr ? `: ${stderr}` : ""}`,
      outcomeUnknown: true,
    };
  }
  if (reply.contractVersion !== LEADWRIGHT_CLI_CONTRACT_VERSION) {
    return { kind: "contract_mismatch", expected: LEADWRIGHT_CLI_CONTRACT_VERSION, actual: reply.contractVersion };
  }
  if (run.exitCode === 0) {
    return reply.ok
      ? { kind: "ok", reply }
      : { kind: "transport_failed", reason: `${label} exited 0 with a refusal`, outcomeUnknown: true };
  }
  if (reply.ok) {
    return { kind: "transport_failed", reason: `${label} exited ${String(run.exitCode)} with a success reply`, outcomeUnknown: true };
  }
  // An undocumented exit (or a kill) is failed, and so is an error.code that is unknown,
  // names another exit, or is missing (only secrets answer "error as text", contract notes).
  let exit = (run.exitCode === null ? undefined : EXIT_NAMES.get(run.exitCode)) ?? "failed";
  const code = errorCode(reply);
  if (code === undefined ? args[0] !== "secrets" : ERROR_CODE_EXIT[code] !== exit) exit = "failed";
  return { kind: "refused", exit: exit === "ok" ? "failed" : exit, reply };
}

/** Removes every occurrence of `secret` from the reply's strings. */
function scrubSecret(outcome: LeadwrightCliOutcome, secret: string): LeadwrightCliOutcome {
  if (outcome.kind === "transport_failed") return { ...outcome, reason: outcome.reason.split(secret).join("[operator secret]") };
  if (outcome.kind !== "ok" && outcome.kind !== "refused") return outcome;
  const text = JSON.stringify(outcome.reply);
  if (!text.includes(secret)) return outcome;
  return { ...outcome, reply: JSON.parse(text.split(secret).join("[operator secret]")) as LeadwrightCliReply };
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

export const LEADWRIGHT_SECRETS_CONTRACT_VERSION = 2;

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
  if (contract.reply.command !== "contract") {
    return { kind: "transport_failed", reason: "leadwright contract answered for another command", outcomeUnknown: false };
  }
  if (contract.reply.secretsContractVersion !== LEADWRIGHT_SECRETS_CONTRACT_VERSION) {
    return { kind: "contract_mismatch", expected: LEADWRIGHT_SECRETS_CONTRACT_VERSION, actual: contract.reply.secretsContractVersion };
  }
  const secretDeps: OperatorSecretDeps = { ...options.secretDeps };
  if (secretDeps.env === undefined && options.leadsRoot !== undefined) {
    secretDeps.env = { ...process.env, LEADWRIGHT_LEADS_ROOT: options.leadsRoot };
  }
  const secret = readOperatorSecret(secretDeps);
  if (!secret.ok) return { kind: "secret_unavailable", reason: secret.reason, message: secret.message };
  const outcome = await runCli(checkoutRoot, args, { ...options.input, operatorSecret: secret.secret }, options, secret.secret);
  return scrubSecret(outcome, secret.secret);
}

export interface LeadwrightCliHttp {
  status: 200 | 403 | 404 | 409 | 412 | 422 | 500 | 502 | 503;
  body: Record<string, unknown>;
}

function message(reply: LeadwrightCliReply): string {
  // The secrets commands keep "error as text" (contract invocation notes).
  const error: unknown = reply.error;
  if (typeof error === "string") return error.slice(0, 500);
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
      // The message names the secret file and the account: server log only.
      console.warn(`[leadwright-cli] operator secret unavailable: ${outcome.message}`);
      return { status: 503, body: { error: "operator_secret_unavailable", reason: outcome.reason } };
    case "contract_mismatch":
      return { status: 502, body: { error: "leadwright_contract_mismatch", expected: outcome.expected, actual: outcome.actual } };
    case "transport_failed":
      // The reason (stderr, paths) stays in the server log, never the browser.
      console.warn(`[leadwright-cli] ${outcome.reason.slice(0, 500)}`);
      return { status: 502, body: { error: "leadwright_transport_failed", outcomeUnknown: outcome.outcomeUnknown } };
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
    case "failed": {
      // Without the CLI's own `applied` the outcome is unknown ("re-read first").
      const error: unknown = reply.error;
      const said = typeof error === "object" && error !== null ? (error as { applied?: unknown }).applied : undefined;
      const applied = typeof said === "boolean" ? said : null;
      return { status: 502, body: { error: "leadwright_failed", message: msg, applied, outcomeUnknown: applied === null } };
    }
  }
}
