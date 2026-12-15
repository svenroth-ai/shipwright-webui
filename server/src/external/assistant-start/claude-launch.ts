/*
 * claude-launch.ts — the Claude Code process of an assistant task
 * (assistant-sessions WU 4A1, brief 3b; spike WU S and its doubt review).
 *
 * No shell. The pty runs Claude Code itself with an argv array
 * (`PtySpawnOpts.claude`), so no shell parses the task title or text:
 * `% & | ^ " < >` reach the CLI unchanged (the spike's `cmd /d /c "set
 * VAR=..&& claude .."` form would have run them through cmd.exe, and the
 * shared escapers in core/shell-quote.ts miss cmd metacharacters and the
 * PowerShell Unicode quotes). With no shell, LEADWRIGHT_ASSISTANT sits in
 * the Claude Code process env only, which is what "not in the shell" asks.
 *
 * argv order follows the command the spike ran successfully: the template's
 * `--session-id <uuid> --name <title> <prompt>`, then the perimeter flags
 * (`--settings`, `--permission-mode default|dontAsk` as the launch spec pins it,
 * `--tools`, `--allowedTools` with one argument per permission rule,
 * `--strict-mcp-config --setting-sources user`, `--plugin-dir` per plugin, and
 * last `--mcp-config <file>` when the launch spec names one).
 * The prompt precedes the variadic flags so none of them swallows it.
 *
 * Environment (merged over the server env by terminal/spawn-env.ts): the
 * Leadwright session variables from the checked launch spec plus
 * LEADWRIGHT_ASSISTANT; a variable Leadwright left out (LEADWRIGHT_CONFIG
 * without a config, LEADWRIGHT_NO_SESSION_HOOK for a watched task) is removed
 * rather than inherited. Credentials are removed too: the leads-route shared
 * secret of this server (SHIPWRIGHT_LEADS_ROUTE_SECRET) would let a session
 * call the secret-gated Leadwright routes. The operator secret and the daemon
 * token are never in the server env (read from their files per call).
 *
 * On Windows only a `claude.exe` is run: a `.cmd` / `.bat` shim would hand the
 * argv to cmd.exe after all.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { platform as osPlatform } from "node:os";

import { resolveClaudeBinWith, type ResolveClaudeBinDeps } from "../../core/claude-bin-resolver.js";
import type { LaunchPlan } from "./launch-spec-check.js";

const SESSION_VARS = ["LEADWRIGHT_CLI", "LEADWRIGHT_LEADS_ROOT", "LEADWRIGHT_CONFIG", "LEADWRIGHT_TASK_ID", "LEADWRIGHT_NO_SESSION_HOOK"] as const;
/** Server-env credentials a session must not inherit, by name. */
export const STRIPPED_FROM_SESSION = ["SHIPWRIGHT_LEADS_ROUTE_SECRET"] as const;
/**
 * And by shape (plan review): an assistant session runs with web tools and
 * Bash and accepts prompt injection, so a credential the WebUI server happens
 * to carry (a GitHub token, a cloud key) is not passed on. Claude Code's own
 * login variables stay: without them the session cannot authenticate.
 */
const CREDENTIAL_NAME_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS?)$/i;
const CLAUDE_LOGIN_VARS = new Set(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]);
// eslint-disable-next-line no-control-regex
const CONTROL_RUN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
const MAX_NAME_CHARS = 120;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ClaudeExecutable = { ok: true; file: string } | { ok: false; reason: string };

/** The Claude Code executable the pty may run (an `.exe` on Windows). */
export function resolveClaudeExecutable(deps?: ResolveClaudeBinDeps): ClaudeExecutable {
  const d = deps ?? { platform: osPlatform(), spawnSync, existsSync, env: process.env };
  const file = resolveClaudeBinWith(d);
  if (file === null) return { ok: false, reason: "the Claude Code CLI was not found (set SHIPWRIGHT_CLAUDE_BIN)" };
  if (d.platform === "win32" && !/\.exe$/i.test(file)) {
    return { ok: false, reason: `'${file}' is not claude.exe; a .cmd shim would pass the task text through cmd.exe (set SHIPWRIGHT_CLAUDE_BIN to claude.exe)` };
  }
  return { ok: true, file };
}

/**
 * The session's display name: the task title on one line, capped, with no
 * double quote (see `assertArgvSurvivesWindows`) and no leading dash (never
 * read as an option).
 */
export function sessionName(title: string): string {
  const flat = title.replace(CONTROL_RUN, " ").replace(/"/g, "'").replace(/\s+/g, " ").trim().replace(/^[-\s]+/, "");
  return (flat === "" ? "assistant task" : flat).slice(0, MAX_NAME_CHARS);
}

/**
 * node-pty joins argv into one Windows command line (`argsToCommandLine` in
 * `windowsPtyAgent.js`) and does NOT quote an element that already starts and
 * ends with `"`: such an element with a space in it would split into several
 * arguments, i.e. an option injection. Every other element round-trips
 * (quotes escaped, backslashes doubled before a closing quote). Refuse it.
 */
export function assertArgvSurvivesWindows(argv: readonly string[]): void {
  for (const arg of argv) {
    if (arg.length > 1 && arg.startsWith('"') && arg.endsWith('"')) throw new Error("an argument both starts and ends with a double quote");
  }
}

/**
 * `resume` (WU 4A2): an interrupted session continues from its transcript with
 * the same perimeter, freshly checked; no name and no first prompt (the skill
 * already ran once, the transcript carries the task).
 */
export function claudeArgv(plan: LaunchPlan, sessionUuid: string, title: string, mode: "start" | "resume" = "start", verifiedPriceModel?: string, deferPrompt = verifiedPriceModel !== undefined): string[] {
  if (!UUID_RE.test(sessionUuid)) throw new Error(`session id '${sessionUuid}' is not a UUID`);
  const opening = mode === "resume" ? ["--resume", sessionUuid] : ["--session-id", sessionUuid, "--name", sessionName(title), ...(deferPrompt ? [] : [plan.firstPromptLine])];
  const argv = [
    ...opening,
    // The native proof confirms the active model before input. --fallback-model would enable a fallback.
    ...(verifiedPriceModel === undefined ? [] : ["--model", verifiedPriceModel]),
    "--settings",
    plan.settingsPath,
    // Leadwright pins the mode per launch ('dontAsk' where the CLI honours it, else 'default'); the operator's own user mode never applies.
    "--permission-mode",
    plan.permissionMode,
    "--tools",
    plan.tools.join(","),
    // One argument per rule (contract version 2): a rule such as `Bash(lwcli *)` holds a space and a folder may hold a comma.
    // The variadic option ends at the next flag, and the first prompt (a positional) comes before all of these.
    "--allowedTools",
    ...plan.allowedTools,
    ...plan.extraArgs,
    ...plan.pluginDirs.flatMap((dir) => ["--plugin-dir", dir]),
    // Optional MCP server file (checked inside the task settings folder); --strict-mcp-config above keeps it the only one loaded.
    ...(plan.mcpConfigPath === undefined ? [] : ["--mcp-config", plan.mcpConfigPath]),
  ];
  assertArgvSurvivesWindows(argv);
  return argv;
}

/** The caller env layer for the pty: set what the plan names, remove the rest of the session vars and the credentials. */
export function claudeEnv(plan: LaunchPlan, serverEnv: NodeJS.ProcessEnv = process.env, daemonConfig?: string | null): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  // The session's own CLI calls must find the config the WebUI checked, from any cwd: absolute, or none (doubt review).
  if (daemonConfig !== undefined) env.LEADWRIGHT_DAEMON_CONFIG = daemonConfig ?? undefined;
  for (const key of Object.keys(serverEnv)) if (CREDENTIAL_NAME_RE.test(key) && !CLAUDE_LOGIN_VARS.has(key.toUpperCase())) env[key] = undefined;
  for (const key of SESSION_VARS) env[key] = plan.env[key];
  for (const key of STRIPPED_FROM_SESSION) env[key] = undefined;
  env.LEADWRIGHT_ASSISTANT = plan.claudeOnlyEnv.LEADWRIGHT_ASSISTANT;
  return env;
}
