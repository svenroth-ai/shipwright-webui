/*
 * launch-spec-check.ts — checks Leadwright's `task-launch-spec` reply before
 * anything is started (assistant-sessions WU 4A1, brief 3b; spike WU S).
 *
 * Contract consumed: Leadwright origin/main 4a927cc (wake-session unit 2B,
 * PR #184, CLI contract version 2; read-only, see types/leadwright-vendor-
 * revision.ts for the recorded revision and the minimum compatible one):
 * command `node <checkout>/bin/leadwright.mjs task-launch-spec <taskId>
 * --webui-checkout <folder>`, reply schema entry `task-launch-spec` of
 * `schemas/leadwright-cli-contract.json` (vendored): `{contractVersion: 2, ok:
 * true, command: "task-launch-spec", taskId, kind: "task"|"skill-check"|"wake",
 * assistant, skill, cwd, settingsPath, settingsDir, tools[], allowedTools[],
 * permissionMode: "default"|"dontAsk", shimPath, extraArgs[], pluginDirs[],
 * env{}, claudeOnlyEnv{}, firstPromptLine, controlHint?}`. Version 2 changed
 * the meaning of `allowedTools`: its entries are PERMISSION RULES, not plain
 * tool names: `Bash(lwcli *)` and `Write(<folder>/**)` / `Edit(<folder>/**)`
 * (no bare Bash, Write or Edit), and `shimPath` is the one program a session's
 * shell command may run (Leadwright's gate rewrites `lwcli` to it; no PATH
 * entry is needed or set). Origin of the earlier contract (1eb60d0, LW 4C): (the brief listed neither `taskId`,
 * `skill` nor `cwd`; the code has them). Leadwright `daemon/leadwright-cli-
 * task-launch.ts` builds it; `lib/task-launch-spec.ts` holds the perimeter.
 *
 * The start route trusts this reply, never the request body; this module is
 * where the WebUI checks that the reply stays inside the perimeter it agreed
 * to. Every check fails closed:
 *   - the reply is for this task and names the task's own claimer, an id
 *     of `[a-z0-9-]` only (spike 5b);
 *   - `cwd` is `<leadsRoot>/<assistant>/work` and `settingsDir` is
 *     `<leadsRoot>/.task-settings` (real paths, not links), and the
 *     `--settings` file is a regular file directly inside that folder;
 *   - tools are plain tool names (never an option, never PowerShell or
 *     NotebookEdit); allow rules are the version 2 grammar of
 *     launch-spec-rules.ts (no bare Bash, Write or Edit; Write/Edit only on the
 *     assistant's working folder or one of its writeRoots); `permissionMode`
 *     is `default` or `dontAsk` (Leadwright pins it per launch, brief 4.1 rev 3;
 *     any other value is refused) and is passed on to the CLI; `shimPath` is a
 *     regular `.lwcli` file directly inside the task settings folder and is
 *     required with the Bash rule; `extraArgs`
 *     is exactly `--strict-mcp-config --setting-sources user` (pinned: a
 *     Leadwright that widens the perimeter needs a WebUI change first);
 *     `mcpConfigPath` is optional: when present it is an absolute path to a regular file with exactly one name (no symbolic link or junction and no hard link; `settingsPath` keeps its looser check)
 *     directly inside the task settings folder, checked like `settingsPath`, and
 *     is never read here; `--strict-mcp-config` stays, so it is the only MCP
 *     server file a session loads. The WebUI does NOT bound what the servers in that
 *     file may do or which of their tools `allowedTools` names (`mcp__<server>__<tool>`
 *     is an admitted plain name): that fence is the launcher's, which is why the file
 *     must come from the launcher's own settings folder;
 *     every plugin folder is an existing absolute folder;
 *   - `kind` is the task's own kind (a task of the row's kind `wake` is
 *     launched only as `wake`, never as another kind's perimeter);
 *   - `env` holds only the five Leadwright session variables of brief 3b,
 *     for this task and this leads folder; `claudeOnlyEnv` holds exactly
 *     LEADWRIGHT_ASSISTANT for this assistant;
 *   - `firstPromptLine` is ONE skill call `/<skill>` or `/<plugin>:<skill>`
 *     followed by text, on one line (no control character could submit early).
 */
import { assistantPath, sharedPath } from "../../core/leadwright-home-paths.js";
import { lstat as realLstat, realpath as realRealpath, stat as realStat } from "node:fs/promises";
import path from "node:path";

import { samePlace } from "../../core/leadwright-cli-env.js";
import { BASH_RULE, checkAllowedRules } from "./launch-spec-rules.js";

export const ASSISTANT_ID_RE = /^[a-z0-9-]+$/;
export const PINNED_EXTRA_ARGS = ["--strict-mcp-config", "--setting-sources", "user"] as const;
const TOOL_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const SKILL_CALL_RE = /^\/[A-Za-z0-9][A-Za-z0-9._-]*(?::[A-Za-z0-9][A-Za-z0-9._-]*)?$/;
// C0, DEL, C1 controls and the line/paragraph separators (written as escapes).
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const MAX_PROMPT_CHARS = 16_000;
const ENV_ALLOWED = new Set(["LEADWRIGHT_CLI", "LEADWRIGHT_LEADS_ROOT", "LEADWRIGHT_CONFIG", "LEADWRIGHT_TASK_ID", "LEADWRIGHT_NO_SESSION_HOOK"]);
const ENV_REQUIRED = ["LEADWRIGHT_CLI", "LEADWRIGHT_LEADS_ROOT", "LEADWRIGHT_TASK_ID"] as const;

export type LaunchKind = "task" | "skill-check" | "wake";

export interface LaunchPlan {
  taskId: string;
  kind: LaunchKind;
  assistant: string;
  cwd: string;
  settingsPath: string;
  tools: string[];
  /** Permission rules (contract version 2), not plain tool names. */
  allowedTools: string[];
  permissionMode: "default" | "dontAsk";
  /** The launch's `lwcli` shim; the session's shell gate rewrites to it, so no PATH entry is set. */
  shimPath?: string;
  /** Optional MCP server file inside the task settings folder; the CLI gets `--mcp-config <path>` after every other flag. */
  mcpConfigPath?: string;
  extraArgs: string[];
  pluginDirs: string[];
  env: Record<string, string>;
  claudeOnlyEnv: { LEADWRIGHT_ASSISTANT: string };
  firstPromptLine: string;
  model?: string;
  modelPurpose?: "assistant" | "learning";
}

export type LaunchSpecCheck = { ok: true; plan: LaunchPlan } | { ok: false; problem: string };

export interface LaunchSpecFsDeps {
  realpath?: (p: string) => Promise<string>;
  lstat?: (p: string) => Promise<{ isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean; nlink?: number }>;
  stat?: (p: string) => Promise<{ isDirectory(): boolean }>;
  platform?: NodeJS.Platform;
}

class Refused extends Error {}
const refuse = (problem: string): never => {
  throw new Refused(problem);
};

/** The tools a session never gets (brief 4.1: no PowerShell tool, no NotebookEdit). */
const FORBIDDEN_TOOLS = new Set(["PowerShell", "NotebookEdit"]);

function stringList(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.length === 0) return refuse(`${what} is not a non-empty list`);
  for (const v of value) if (typeof v !== "string" || !TOOL_NAME_RE.test(v) || FORBIDDEN_TOOLS.has(v)) refuse(`${what} holds '${String(v)}', which is not a tool name a session may have`);
  return value as string[];
}

function plainString(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "" || CONTROL_RE.test(value)) return refuse(`${what} is not a plain one-line string`);
  return value;
}

export interface LaunchSpecExpectation {
  taskId: string;
  claimedBy: string;
  leadsRoot: string;
  /** When set, env LEADWRIGHT_CLI must name this file (`<checkout>/bin/leadwright.mjs`). */
  leadwrightCli?: string;
  /** When set, the daemon config the WebUI's own CLI call loaded (null: none); env LEADWRIGHT_CONFIG must be absent or name it. */
  configPath?: string | null;
  /** The task row's own kind (`leadTaskKind`, absent = `task`): the reply's kind must equal it. When unset, any known kind passes. */
  kind?: LaunchKind;
  /**
   * The assistant's `writeRoots` from leadwright.json. A Write/Edit rule may name only the working folder or one of
   * these; unset (a caller that has no record) leaves no root, so only the working folder is admitted.
   */
  writeRoots?: readonly string[];
}

/** Checks a `task-launch-spec` success reply against the task and the WebUI's leads folder. */
export async function checkLaunchSpec(reply: Record<string, unknown>, expect: LaunchSpecExpectation, deps: LaunchSpecFsDeps = {}): Promise<LaunchSpecCheck> {
  const realpath = deps.realpath ?? realRealpath;
  const lstat = deps.lstat ?? realLstat;
  const stat = deps.stat ?? realStat;
  const same = (a: string, b: string) => samePlace(a, b, deps.platform ?? process.platform);
  const real = async (p: string, what: string): Promise<string> => {
    if (!path.isAbsolute(p)) refuse(`${what} '${p}' is not an absolute path`);
    try {
      return await realpath(p);
    } catch {
      return refuse(`${what} '${p}' does not exist`);
    }
  };
  try {
    if (reply.taskId !== expect.taskId) refuse(`the reply is for task '${String(reply.taskId)}', not '${expect.taskId}'`);
    const assistant = plainString(reply.assistant, "assistant");
    if (!ASSISTANT_ID_RE.test(assistant)) refuse(`assistant '${assistant}' is not an id of [a-z0-9-]`);
    if (assistant !== expect.claimedBy) refuse(`Leadwright launches for '${assistant}', but the task is claimed by '${expect.claimedBy}'`);
    if (reply.kind !== "task" && reply.kind !== "skill-check" && reply.kind !== "wake") refuse(`kind '${String(reply.kind)}' is unknown`);
    if (expect.kind !== undefined && reply.kind !== expect.kind) refuse(`the reply is for a '${String(reply.kind)}' launch, but the task is of kind '${expect.kind}'`);

    const cwd = await real(plainString(reply.cwd, "cwd"), "cwd");
    const ownWork = await real(assistantPath(expect.leadsRoot, assistant, "work"), "the assistant's working folder");
    if (!same(cwd, ownWork)) {
      refuse(`cwd '${cwd}' is not the assistant's own working folder`);
    }
    const settingsDirGiven = plainString(reply.settingsDir, "settingsDir");
    const settingsDir = await real(settingsDirGiven, "settingsDir");
    if ((await lstat(settingsDirGiven)).isSymbolicLink()) refuse(`settingsDir '${settingsDirGiven}' is a link`);
    if (!same(settingsDir, await real(sharedPath(expect.leadsRoot, ".task-settings"), "the task settings folder"))) {
      refuse(`settingsDir '${settingsDir}' is not Leadwright's task settings folder in the leads folder`);
    }
    const settingsGiven = plainString(reply.settingsPath, "settingsPath");
    const settingsStat = await lstat(settingsGiven).catch(() => refuse(`settingsPath '${settingsGiven}' does not exist`));
    if (settingsStat.isSymbolicLink() || !settingsStat.isFile()) refuse(`settingsPath '${settingsGiven}' is not a regular file`);
    const settingsPath = await real(settingsGiven, "settingsPath");
    if (!same(path.dirname(settingsPath), settingsDir)) refuse(`settingsPath '${settingsPath}' is outside Leadwright's task settings folder`);

    const tools = stringList(reply.tools, "tools");
    const rules = checkAllowedRules(reply.allowedTools, { allowed: [assistantPath(expect.leadsRoot, assistant, "work"), ownWork, ...(expect.writeRoots ?? [])], same });
    if (!rules.ok) return refuse(rules.problem);
    const allowedTools = rules.rules;
    if (reply.permissionMode !== "default" && reply.permissionMode !== "dontAsk") refuse(`permissionMode '${String(reply.permissionMode)}' is neither 'default' nor 'dontAsk'`);
    // The shell gate rewrites `lwcli` to this file: a Bash rule without it would let the session run a bare `lwcli` off the PATH.
    let shimPath: string | undefined;
    if (reply.shimPath !== undefined) {
      const given = plainString(reply.shimPath, "shimPath");
      const shimStat = await lstat(given).catch(() => refuse(`shimPath '${given}' does not exist`));
      if (shimStat.isSymbolicLink() || !shimStat.isFile()) refuse(`shimPath '${given}' is not a regular file`);
      shimPath = await real(given, "shimPath");
      if (!same(path.dirname(shimPath), settingsDir) || !shimPath.endsWith(".lwcli")) refuse(`shimPath '${shimPath}' is not an .lwcli file inside Leadwright's task settings folder`);
    }
    // Optional (a launcher older than this field never sends it): one MCP server file, checked like settingsPath. Never read here.
    let mcpConfigPath: string | undefined;
    if (reply.mcpConfigPath !== undefined) {
      const given = plainString(reply.mcpConfigPath, "mcpConfigPath");
      if (!path.isAbsolute(given)) refuse(`mcpConfigPath '${given}' is not an absolute path`);
      const mcpStat = await lstat(given).catch(() => refuse(`mcpConfigPath '${given}' does not exist`));
      if (mcpStat.isSymbolicLink() || !mcpStat.isFile()) refuse(`mcpConfigPath '${given}' is not a regular file`);
      // A second name (hard link) could let a writer elsewhere rewrite a file Claude Code runs servers from; only this field is held to it.
      if (mcpStat.nlink !== undefined && mcpStat.nlink > 1) refuse(`mcpConfigPath '${given}' has more than one name (a hard link)`);
      mcpConfigPath = await real(given, "mcpConfigPath");
      if (!same(path.dirname(mcpConfigPath), settingsDir)) refuse(`mcpConfigPath '${mcpConfigPath}' is outside Leadwright's task settings folder`);
    }
    if (allowedTools.includes(BASH_RULE) && shimPath === undefined) refuse("allowedTools has the shell rule, but the reply names no shimPath");
    const extra = reply.extraArgs;
    if (!Array.isArray(extra) || extra.length !== PINNED_EXTRA_ARGS.length || extra.some((v, i) => v !== PINNED_EXTRA_ARGS[i])) {
      refuse(`extraArgs ${JSON.stringify(extra)} are not exactly ${PINNED_EXTRA_ARGS.join(" ")}`);
    }
    if (!Array.isArray(reply.pluginDirs)) refuse("pluginDirs is not a list");
    const pluginDirs: string[] = [];
    for (const dir of reply.pluginDirs as unknown[]) {
      const resolved = await real(plainString(dir, "a plugin folder"), "plugin folder");
      if (!(await stat(resolved)).isDirectory()) refuse(`plugin folder '${resolved}' is not a folder`);
      pluginDirs.push(resolved);
    }

    const rawEnv = reply.env;
    if (typeof rawEnv !== "object" || rawEnv === null || Array.isArray(rawEnv)) return refuse("env is not an object");
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawEnv)) {
      if (!ENV_ALLOWED.has(key)) refuse(`env names '${key}', which is not a Leadwright session variable`);
      env[key] = plainString(value, `env ${key}`);
    }
    for (const key of ENV_REQUIRED) if (env[key] === undefined) refuse(`env lacks ${key}`);
    if (env.LEADWRIGHT_TASK_ID !== expect.taskId) refuse("env LEADWRIGHT_TASK_ID is not this task");
    if (!same(env.LEADWRIGHT_LEADS_ROOT, expect.leadsRoot)) refuse("env LEADWRIGHT_LEADS_ROOT is not the WebUI's leads folder");
    if (env.LEADWRIGHT_NO_SESSION_HOOK !== undefined && env.LEADWRIGHT_NO_SESSION_HOOK !== "1") refuse("env LEADWRIGHT_NO_SESSION_HOOK is not '1'");
    // The session's own CLI calls must reach the same Leadwright and the same config (plan review).
    if (expect.leadwrightCli !== undefined && !same(env.LEADWRIGHT_CLI, expect.leadwrightCli)) refuse("env LEADWRIGHT_CLI is not the configured Leadwright checkout's CLI");
    if (expect.configPath !== undefined && env.LEADWRIGHT_CONFIG !== undefined && (expect.configPath === null || !same(env.LEADWRIGHT_CONFIG, expect.configPath))) {
      refuse("env LEADWRIGHT_CONFIG names another daemon config than the one the WebUI checked");
    }

    const only = reply.claudeOnlyEnv;
    if (typeof only !== "object" || only === null || Array.isArray(only)) return refuse("claudeOnlyEnv is not an object");
    const onlyKeys = Object.keys(only);
    if (onlyKeys.length !== 1 || (only as Record<string, unknown>).LEADWRIGHT_ASSISTANT !== assistant) {
      refuse("claudeOnlyEnv is not exactly LEADWRIGHT_ASSISTANT for this assistant");
    }

    const prompt = reply.firstPromptLine;
    if (typeof prompt !== "string" || prompt.length > MAX_PROMPT_CHARS || CONTROL_RE.test(prompt)) refuse("firstPromptLine is not one line of text");
    const head = (prompt as string).split(" ", 1)[0];
    if (!SKILL_CALL_RE.test(head)) refuse(`firstPromptLine does not start with one skill call (it starts '${head.slice(0, 80)}')`);

    const model = reply.model;
    const modelPurpose = reply.modelPurpose;
    if (model !== undefined && (typeof model !== "string" || model.length > 100 || !/^(?:sonnet|opus|haiku|claude-[a-z0-9]+(?:-[a-z0-9]+)*)$/.test(model)))
      return refuse("invalid launch model");
    if (modelPurpose !== undefined && modelPurpose !== "assistant" && (modelPurpose !== "learning" || reply.kind !== "wake"))
      return refuse("invalid launch model purpose");

    return {
      ok: true,
      plan: {
        taskId: expect.taskId,
        kind: reply.kind as LaunchPlan["kind"],
        assistant,
        cwd,
        settingsPath,
        tools,
        allowedTools,
        permissionMode: reply.permissionMode as LaunchPlan["permissionMode"],
        ...(shimPath === undefined ? {} : { shimPath }),
        ...(mcpConfigPath === undefined ? {} : { mcpConfigPath }),
        extraArgs: [...PINNED_EXTRA_ARGS],
        pluginDirs,
        env,
        claudeOnlyEnv: { LEADWRIGHT_ASSISTANT: assistant },
        firstPromptLine: prompt as string,
        ...(typeof model === "string" ? { model } : {}),
        ...(modelPurpose === "assistant" || modelPurpose === "learning" ? { modelPurpose } : {}),
      },
    };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, problem: err.message };
    return { ok: false, problem: `the launch could not be checked: ${(err as Error).message}` };
  }
}
