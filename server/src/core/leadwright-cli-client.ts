/*
 * leadwright-cli-client.ts — the ONE client for the Leadwright CLI, the only
 * writer of `<leadsRoot>/leadwright.json` (assistant-sessions WU B2, brief
 * 5b/5c). Every WebUI -> Leadwright write (WU 4A1 and later) goes through
 * `runLeadwrightCli`; a call acting for the operator goes through
 * `runLeadwrightOperatorCli` behind the operator-route guard
 * (`lib/operator-route-guard.ts`).
 *
 * Contract: Leadwright `schemas/leadwright-cli-contract.json` v2 (vendored,
 * drift-checked, pinned by `leadwright-cli-client.contract.test.ts`; version 2
 * is Leadwright 4a927cc, wake-session unit 2B: `task-launch-spec`'s
 * `allowedTools` became permission rules, see assistant-start/launch-spec-rules.ts;
 * the revision this copy was taken from is in types/leadwright-vendor-revision.ts):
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
 * variables are dropped on every spawn (`leadwrightChildEnv`). With
 * `leadsRoot` set, the daemon config the child will load must agree with it
 * (and with `sdkSessionsPath` when given) or nothing runs (WU 4A1,
 * `leadwright-cli-env.ts`). A success reply must name the command asked.
 * The browser never sees stderr, a process reason or the secret (scrubbed);
 * a successful reply is returned whole, and the consuming route projects
 * the fields it shows (WU 4A1+, e.g. never `env` of `task-launch-spec`).
 */
import path from "node:path";
import os from "node:os";
import { usesHomeLayout } from "./leadwright-home.js";

import { checkLeadwrightConfigAgreement, leadwrightChildEnv, samePlace, type ConfigAgreementDeps, type ConfigMismatchCode } from "./leadwright-cli-env.js";
import { runLeadwrightProcess, type LeadwrightProcessOptions } from "./leadwright-process.js";
import { readOperatorSecret, type OperatorSecretDeps } from "./leadwright-operator-secret.js";

export const LEADWRIGHT_CLI_CONTRACT_VERSION = 2;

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

/** Why a call did not end in a usable reply; logged instead of the reason, which carries stderr and paths. */
export type TransportFailure = "not_run" | "no_json_reply" | "refusal_with_exit_0" | "reply_for_other_command" | "success_with_nonzero_exit" | "command_unsupported";

export type LeadwrightCliOutcome =
  | { kind: "ok"; reply: LeadwrightCliReply }
  | { kind: "refused"; exit: Exclude<LeadwrightCliExitName, "ok">; reply: LeadwrightCliReply }
  | { kind: "not_configured" }
  | { kind: "secret_unavailable"; reason: string; message: string }
  | { kind: "contract_mismatch"; expected: number; actual: unknown }
  /** The daemon config the CLI would load names another leads folder or task list (nothing ran). */
  | { kind: "config_mismatch"; code: ConfigMismatchCode; reason: string }
  /** `outcomeUnknown`: the child ran but gave no usable reply (killed at the
   *  deadline or output cap, or no JSON), so a write may have been applied:
   *  re-read before retrying. */
  | { kind: "transport_failed"; code: TransportFailure; missingFeature?: "assistantChatOptions" | "homeLayout"; reason: string; outcomeUnknown: boolean };

export interface RunLeadwrightCliOptions extends LeadwrightProcessOptions {
  /** Fields of the one stdin object (`record`, `change`, `text`, ...). */
  input?: Record<string, unknown>;
  /** Injected for tests; production uses `process.execPath`. */
  nodePath?: string;
  /** The WebUI's leads folder (`config.leadsRoot`); passed to the child as
   *  LEADWRIGHT_LEADS_ROOT. */
  leadsRoot?: string;
  /** The WebUI's task list; with `leadsRoot`, the CLI must read this one. */
  sdkSessionsPath?: string;
  configDeps?: ConfigAgreementDeps;
}

export { leadwrightChildEnv };

/**
 * The `command` a success reply must carry: `state update` for `state update x`, `contract` for `contract`,
 * `wake options` for `wake options --new`, `skill check-task create` for `skill check-task create x` (WU 9A).
 */
export function expectedCommand(args: string[]): string {
  const [group, sub, verb] = args;
  if (sub === undefined || sub.startsWith("-") || !["state", "watch", "skill", "learning", "output", "item", "message", "inbox", "wake", "observation", "daemon", "setup", "work", "assistant"].includes(group)) return group;
  // `state trust set|clear <id> ...` answers for the full three-word command (WU 6).
  if (group === "state" && (sub === "trust" || sub === "trust-rejections") && (args[2] === "set" || args[2] === "clear")) return `state ${sub} ${args[2]}`;
  if (group === "skill" && sub === "check-task" && verb !== undefined && !verb.startsWith("-")) return `skill check-task ${verb}`;
  return group === "state" && sub === "restore" && args.includes("--preview") ? "state restore --preview" : `${group} ${sub}`;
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
  const env = leadwrightChildEnv(options);
  if (options.leadsRoot !== undefined) {
    const agreement = checkLeadwrightConfigAgreement(
      { checkoutRoot, leadsRoot: options.leadsRoot, childEnv: env, sdkSessionsPath: options.sdkSessionsPath },
      options.configDeps,
    );
    if (!agreement.ok) return { kind: "config_mismatch", code: agreement.code, reason: agreement.reason };
  }
  const run = await runLeadwrightProcess(
    {
      command: options.nodePath ?? process.execPath,
      args: [leadwrightCliEntry(checkoutRoot), ...args, ...(stdinObject !== undefined ? ["--stdin"] : [])],
      cwd: checkoutRoot,
      stdinText: stdinObject !== undefined ? JSON.stringify(stdinObject) : undefined,
      env,
    },
    label,
    options,
  );
  if (!run.ran) return { kind: "transport_failed", code: "not_run", reason: run.reason, outcomeUnknown: run.mayHaveRun };

  const reply = parseReply(run.stdout);
  if (reply === null) {
    // Scrub before cutting, so no part of the secret survives the cut.
    const stderr = (secret ? run.stderr.split(secret).join("[operator secret]") : run.stderr).trim().slice(0, 500);
    return {
      kind: "transport_failed",
      code: "no_json_reply",
      reason: `${label} gave no JSON reply (exit ${String(run.exitCode)})${stderr ? `: ${stderr}` : ""}`,
      outcomeUnknown: true,
    };
  }
  if (reply.contractVersion !== LEADWRIGHT_CLI_CONTRACT_VERSION) {
    return { kind: "contract_mismatch", expected: LEADWRIGHT_CLI_CONTRACT_VERSION, actual: reply.contractVersion };
  }
  if (run.exitCode === 0) {
    if (!reply.ok) return { kind: "transport_failed", code: "refusal_with_exit_0", reason: `${label} exited 0 with a refusal`, outcomeUnknown: true };
    // The secrets commands keep their own reply shape; every other success must name the command asked.
    if (args[0] !== "secrets" && reply.command !== expectedCommand(args)) {
      return { kind: "transport_failed", code: "reply_for_other_command", reason: `${label} answered for '${String(reply.command)}'`, outcomeUnknown: true };
    }
    return { kind: "ok", reply };
  }
  if (reply.ok) {
    return { kind: "transport_failed", code: "success_with_nonzero_exit", reason: `${label} exited ${String(run.exitCode)} with a success reply`, outcomeUnknown: true };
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

function requiresHomeLayout(options: RunLeadwrightCliOptions): boolean {
  const root = options.leadsRoot;
  if (!root) return false;
  const home = (options.configDeps?.homedir ?? os.homedir)();
  return samePlace(root, path.join(home, ".leadwright")) || usesHomeLayout(root);
}

function homeContractRefusal(contract: LeadwrightCliOutcome): LeadwrightCliOutcome {
  if (contract.kind !== "ok" || contract.reply.homeLayoutVersion === 2) return contract;
  return { kind: "transport_failed", code: "command_unsupported", outcomeUnknown: false, missingFeature: "homeLayout",
    reason: "The installed Leadwright version does not support the selected storage layout. Update Leadwright before proceeding." };
}

/** Runs one CLI command from the configured checkout. Fails closed when unset. */
export async function runLeadwrightCli(
  checkoutRoot: string | undefined,
  args: string[],
  options: RunLeadwrightCliOptions = {},
): Promise<LeadwrightCliOutcome> {
  if (!checkoutRoot) return { kind: "not_configured" };
  if (requiresHomeLayout(options)) {
    if (args[0] === "contract") return homeContractRefusal(await runCli(checkoutRoot, args, undefined, options));
    const contract = await checkLeadwrightCliContract(checkoutRoot, { ...options, onClosed: undefined, onStderrLine: undefined });
    if (contract.kind !== "ok") {
      options.onClosed?.();
      return contract;
    }
  }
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
  /** Optional capability that the CLI must advertise before an authenticated call. */
  requiredCommandUsage?: string;
  requiredCreatorChatVersion?: number;
  requiredCreatorConversationVersion?: number;
  requiredCreatorWorkspaceVersion?: number;
  requiredCreatorDraftsVersion?: number;
  requiredCreatorAdminVersion?: number;
  requiredCreatorMaintenanceVersion?: number;
  requiredCreatorEvaluationVersion?: number;
  requiredCreatorPrepareVersion?: number;
  requiredCreatorSuggestionsVersion?: number;
  requiredWorkReviewsVersion?: number;
  requiredSharedSkillsVersion?: number;
  requiredLearningFocusVersion?: number;
  requiredLearningReviewVersion?: number;
  requiredAssistantSchedulesVersion?: number;
  requiredAssistantScheduleWeekdayVersion?: number;
  requiredOutputVersion?: number;
  requiredWorkPlanVersion?: number;
  requiredAssistantChatVersion?: number;
  requiredAssistantChatOptionsVersion?: number;
  requiredContextDocumentsVersion?: number;
  /** Internal caller cancellation before the authenticated CLI dispatch. */
  beforeDispatch?: () => boolean;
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
  // `onClosed` belongs to the command, not to the read-only contract probe in front of it (WU 14C 3f-bis, fixed in WU 12).
  const contract = await checkLeadwrightCliContract(checkoutRoot, { ...options, onClosed: undefined, onStderrLine: undefined });
  // Nothing that writes was spawned before the command: report the end now so a caller's in-flight key is not held for a probe.
  if (contract.kind !== "ok") {
    options.onClosed?.();
    return contract;
  }
  if (contract.reply.secretsContractVersion !== LEADWRIGHT_SECRETS_CONTRACT_VERSION) {
    options.onClosed?.();
    return { kind: "contract_mismatch", expected: LEADWRIGHT_SECRETS_CONTRACT_VERSION, actual: contract.reply.secretsContractVersion };
  }
  if (options.requiredCommandUsage !== undefined &&
      (!Array.isArray(contract.reply.commands) || !contract.reply.commands.includes(options.requiredCommandUsage))) {
    options.onClosed?.();
    return {
      kind: "transport_failed", code: "command_unsupported",
      reason: "The installed Leadwright CLI does not advertise the required command.", outcomeUnknown: false,
    };
  }
  if (options.requiredCreatorChatVersion !== undefined && contract.reply.creatorChatVersion !== options.requiredCreatorChatVersion) {
    options.onClosed?.();
    return { kind: "transport_failed", code: "command_unsupported", reason: "The installed Leadwright CLI does not support native creator chat.", outcomeUnknown: false };
  }
  if (options.requiredCreatorConversationVersion !== undefined && contract.reply.creatorConversationVersion !== options.requiredCreatorConversationVersion) {
    options.onClosed?.();
    return { kind: "transport_failed", code: "command_unsupported", reason: "The installed Leadwright CLI does not support natural creator conversations.", outcomeUnknown: false };
  }
  if (options.requiredCreatorWorkspaceVersion !== undefined && contract.reply.creatorWorkspaceVersion !== options.requiredCreatorWorkspaceVersion) {
    options.onClosed?.();
    return { kind: "transport_failed", code: "command_unsupported", reason: "The installed Leadwright CLI does not support skill authoring workspaces.", outcomeUnknown: false };
  }
  for (const [required, actual] of [
    [options.requiredWorkReviewsVersion, contract.reply.workReviewsVersion],
    [options.requiredSharedSkillsVersion, contract.reply.sharedSkillsVersion],
    [options.requiredLearningFocusVersion, contract.reply.learningFocusVersion],
    [options.requiredLearningReviewVersion, contract.reply.learningReviewVersion],
    [options.requiredAssistantSchedulesVersion, contract.reply.assistantSchedulesVersion],
    [options.requiredAssistantScheduleWeekdayVersion, contract.reply.assistantScheduleWeekdayVersion],
    [options.requiredOutputVersion, contract.reply.outputVersion],
    [options.requiredWorkPlanVersion, contract.reply.workPlanVersion],
    [options.requiredAssistantChatVersion, contract.reply.assistantChatVersion],
    [options.requiredCreatorDraftsVersion, contract.reply.creatorDraftsVersion],
    [options.requiredCreatorAdminVersion, contract.reply.creatorAdminVersion],
    [options.requiredCreatorMaintenanceVersion, contract.reply.creatorMaintenanceVersion],
    [options.requiredCreatorEvaluationVersion, contract.reply.creatorEvaluationVersion],
    [options.requiredCreatorPrepareVersion, contract.reply.creatorPrepareVersion],
    [options.requiredCreatorSuggestionsVersion, contract.reply.creatorSuggestionsVersion],
    [options.requiredContextDocumentsVersion, contract.reply.contextDocumentsVersion],
  ]) {
    if (required !== undefined && actual !== required) {
      options.onClosed?.();
      return { kind: "transport_failed", code: "command_unsupported", reason: "The installed Leadwright CLI does not support this feature.", outcomeUnknown: false };
    }
  }
  if (options.requiredAssistantChatOptionsVersion !== undefined &&
      contract.reply.assistantChatOptionsVersion !== options.requiredAssistantChatOptionsVersion) {
    options.onClosed?.();
    return { kind:"transport_failed", code:"command_unsupported", outcomeUnknown:false,
      ...(Object.hasOwn(contract.reply,"assistantChatOptionsVersion") ? {} : {missingFeature:"assistantChatOptions" as const}),
      reason:"The installed CLI does not support these assistant conversation options." };
  }
  const secretDeps: OperatorSecretDeps = { ...options.secretDeps };
  if (secretDeps.env === undefined && options.leadsRoot !== undefined) {
    secretDeps.env = leadwrightChildEnv(options);
  }
  const secret = readOperatorSecret(secretDeps);
  if (!secret.ok) {
    options.onClosed?.();
    return { kind: "secret_unavailable", reason: secret.reason, message: secret.message };
  }
  if (options.beforeDispatch && !options.beforeDispatch()) {
    options.onClosed?.();
    return { kind: "transport_failed", code: "not_run", reason: "The request was cancelled before dispatch.", outcomeUnknown: false };
  }
  const observer = options.onStderrLine;
  const commandOptions = observer ? { ...options, onStderrLine: (line: string) => observer(line.split(secret.secret).join("[operator secret]")) } : options;
  const chat=options.input?.chat;
  const interactive=options.requiredAssistantChatOptionsVersion===1 && contract.reply.assistantChatToolsVersion===1 &&
    chat && typeof chat==="object" && "action" in chat && (chat.action==="options" || chat.action==="begin" && "options" in chat);
  const input=interactive ? {...options.input,chat:{...chat,interactive:true}} : options.input;
  const outcome = await runCli(checkoutRoot, args, { ...input, operatorSecret: secret.secret }, commandOptions, secret.secret);
  return scrubSecret(outcome, secret.secret);
}

export { leadwrightCliHttp, type LeadwrightCliHttp } from "./leadwright-cli-http.js";
