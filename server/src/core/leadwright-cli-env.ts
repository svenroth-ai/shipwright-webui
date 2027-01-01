/*
 * leadwright-cli-env.ts — the environment of every Leadwright child process
 * and the check that the CLI will write the leads folder the WebUI reads
 * (assistant-sessions WU 4A1; carried over from WU B2's Stage-3 doubt review).
 *
 * Why the check exists: Leadwright's CLI does not take its state folder from
 * LEADWRIGHT_LEADS_ROOT when it finds a daemon config. It discovers the config
 * (Leadwright origin/main `lib/daemon-config-discovery.ts`: `--config`, else a
 * non-blank LEADWRIGHT_DAEMON_CONFIG, else `<leadsRoot>/daemon-config.json`
 * when that file exists) and then uses the config's OWN `leadsRoot`
 * (`daemon/config.ts`: `data.leadsRoot ?? resolveLeadsRoot(env)`) and its own
 * `sdkSessionsPath` (`data.sdkSessionsPath ?? <home>/.shipwright-webui/
 * sdk-sessions.json`). A config whose `leadsRoot` differs from the WebUI's
 * would make a CLI write exit 0 into a `leadwright.json` the WebUI never
 * reads; one whose `sdkSessionsPath` differs would make `task-launch-spec`
 * read another task list. The daemon refuses the first mismatch at start; the
 * CLI does not, so the WebUI checks before every call and refuses.
 *
 * The config is located exactly as the CLI child will locate it: from the
 * child's own environment (`leadwrightChildEnv`), relative paths resolved
 * against the child's cwd (the checkout). LEADWRIGHT_DAEMON_CONFIG is kept:
 * the operator-secret lookup (`leadwright-operator-secret.ts`, secrets
 * contract v2) follows the same variable, so stripping it would make the CLI
 * check the secret in another folder than the one the WebUI read it from.
 */
import { existsSync as realExistsSync, readFileSync as realReadFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const SESSION_IDENTITY_VARS = ["LEADWRIGHT_TASK_ID", "LEADWRIGHT_ASSISTANT", "LEADWRIGHT_CONFIG"] as const;

/** The server's env minus the session identity (the WebUI is never an assistant), plus the leads folder. */
export function leadwrightChildEnv(options: { leadsRoot?: string }, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  if (options.leadsRoot !== undefined) {
    env.LEADWRIGHT_LEADS_ROOT = options.leadsRoot;
    // Use the already resolved server root in the child's different cwd too.
    if (env.SHIPWRIGHT_LEADS_ROOT !== undefined) env.SHIPWRIGHT_LEADS_ROOT = options.leadsRoot;
  }
  for (const name of SESSION_IDENTITY_VARS) delete env[name];
  return env;
}

export interface ConfigAgreementDeps {
  readFileSync?: (p: string, enc: "utf8") => string;
  existsSync?: (p: string) => boolean;
  homedir?: () => string;
  platform?: NodeJS.Platform;
}

export interface ConfigAgreementInput {
  /** The checkout the CLI runs in (its cwd). */
  checkoutRoot: string;
  /** The WebUI's leads folder (`config.leadsRoot`). */
  leadsRoot: string;
  /** The child's environment, as `leadwrightChildEnv` built it. */
  childEnv: NodeJS.ProcessEnv;
  /** When set, the task list the CLI must read (the WebUI's `sdk-sessions.json`). */
  sdkSessionsPath?: string;
}

/** Which side disagrees. The only part of a refusal that is logged: the reason text names paths taken from the environment. */
export type ConfigMismatchCode = "daemon_config_unreadable" | "leads_root_differs" | "task_list_differs";

export type ConfigAgreement = { ok: true; configPath: string | null } | { ok: false; code: ConfigMismatchCode; reason: string };

/** The server-log line for a refusal: the code and where to look, never the env-derived paths. */
export function configMismatchLog(code: ConfigMismatchCode): string {
  return `the Leadwright daemon config disagrees with the WebUI (${code}); compare SHIPWRIGHT_LEADS_ROOT and LEADWRIGHT_DAEMON_CONFIG with the config's leadsRoot and sdkSessionsPath`;
}

function nonBlank(v: string | undefined): string | undefined {
  return v !== undefined && v.trim() !== "" ? v : undefined;
}

/** Whether two paths name the same place: resolved, case-insensitive on win32 (Leadwright's `leadsRootsAgree`). */
export function samePlace(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/** Checks that the daemon config the CLI will load agrees with the WebUI's leads folder (and task list). */
export function checkLeadwrightConfigAgreement(input: ConfigAgreementInput, deps: ConfigAgreementDeps = {}): ConfigAgreement {
  const read = deps.readFileSync ?? realReadFileSync;
  const exists = deps.existsSync ?? realExistsSync;
  const platform = deps.platform ?? process.platform;
  const resolveIn = (p: string) => path.resolve(input.checkoutRoot, p);

  let configPath = nonBlank(input.childEnv.LEADWRIGHT_DAEMON_CONFIG);
  if (configPath === undefined) {
    const candidate = path.join(input.leadsRoot, "daemon-config.json");
    if (exists(resolveIn(candidate))) configPath = candidate;
  }
  const where = configPath === undefined ? null : resolveIn(configPath);
  let config: Record<string, unknown> = {};
  if (where !== null) {
    let data: unknown;
    try {
      data = JSON.parse(read(where, "utf8").replace(/^\uFEFF/, ""));
    } catch {
      return { ok: false, code: "daemon_config_unreadable", reason: `the Leadwright daemon config '${where}' cannot be read or parsed` };
    }
    if (typeof data === "object" && data !== null && !Array.isArray(data)) config = data as Record<string, unknown>;
  }
  const named = config.leadsRoot;
  if (named !== undefined && (typeof named !== "string" || !samePlace(resolveIn(named), resolveIn(input.leadsRoot), platform))) {
    return {
      ok: false,
      code: "leads_root_differs",
      reason: `the Leadwright daemon config '${where}' names the leads folder '${String(named)}', but the WebUI reads '${input.leadsRoot}'; the CLI would write a leadwright.json the WebUI never reads (set SHIPWRIGHT_LEADS_ROOT or the config's leadsRoot so both agree)`,
    };
  }
  if (input.sdkSessionsPath !== undefined) {
    // Without a config (or without the key) the CLI uses <home>/.shipwright-webui/sdk-sessions.json.
    const own = config.sdkSessionsPath;
    const theirs = own === undefined ? path.join((deps.homedir ?? os.homedir)(), ".shipwright-webui", "sdk-sessions.json") : own;
    if (typeof theirs !== "string" || !samePlace(resolveIn(theirs), input.sdkSessionsPath, platform)) {
      return {
        ok: false,
        code: "task_list_differs",
        reason: `Leadwright reads the task list '${String(theirs)}'${where === null ? " (no daemon config)" : ` (daemon config '${where}')`}, but the WebUI keeps it at '${input.sdkSessionsPath}'`,
      };
    }
  }
  return { ok: true, configPath: where };
}
