/*
 * leadwright-operator-secret.ts — reads Leadwright's operator secret for the
 * server process (assistant-sessions WU B2, brief 5c; owned by LW unit T).
 *
 * Contract consumed: Leadwright `schemas/secrets-contract.json`
 * (contractVersion 2, origin/main). Followed exactly:
 *   - folder discovery: LEADWRIGHT_DAEMON_CONFIG (when set and not blank) is
 *     the daemon config; else `<leadsRoot>/daemon-config.json` when it exists,
 *     with `<leadsRoot>` discovered by the shared home resolver; else no
 *     config. A found config's
 *     `secretsDir` is the folder, else `<home>/.leadwright-secrets`.
 *   - a config that cannot be read or parsed, a `secretsDir` that is not an
 *     absolute path, and a file that cannot be read all DENY — never a
 *     fallback to the default folder.
 *   - `operator.secret` holds 43 base64url characters, optionally followed by
 *     one line ending; anything else denies.
 *   - EACCES/EPERM is a permission refusal naming the file and this account,
 *     never "missing" or "wrong".
 *   - never cached: a rotation refuses the old value at once.
 *
 * The value is returned to the caller only to be written into the CLI's
 * stdin (`leadwright-cli-client.ts`); it is never logged, put in an
 * environment, a command line or a response.
 */
import { existsSync as realExistsSync, readFileSync as realReadFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveLeadwrightHome } from "./leadwright-home.js";

export const OPERATOR_SECRET_FILE = "operator.secret";
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;

export type OperatorSecretResult =
  | { ok: true; secret: string }
  | { ok: false; reason: "config_unreadable" | "secrets_dir_invalid" | "missing" | "permission" | "malformed"; message: string };

export interface OperatorSecretDeps {
  env?: Record<string, string | undefined>;
  homedir?: () => string;
  username?: () => string;
  readFileSync?: (p: string, enc: "utf8") => string;
  existsSync?: (p: string) => boolean;
}

function nonBlank(v: string | undefined): string | undefined {
  return v !== undefined && v.trim() !== "" ? v : undefined;
}

type DirResult = { ok: true; dir: string } | Extract<OperatorSecretResult, { ok: false }>;

/** The secrets folder in effect, per the contract's peer discovery order. */
export function resolveSecretsDir(deps: OperatorSecretDeps = {}): DirResult {
  const env = deps.env ?? process.env;
  const home = (deps.homedir ?? os.homedir)();
  const read = deps.readFileSync ?? realReadFileSync;
  const exists = deps.existsSync ?? realExistsSync;
  const fallback = path.join(home, ".leadwright-secrets");

  let configPath = nonBlank(env.LEADWRIGHT_DAEMON_CONFIG);
  if (configPath === undefined) {
    let leadsRoot: string;
    try { leadsRoot = resolveLeadwrightHome(env, home).root; }
    catch { return { ok: false, reason: "config_unreadable", message: "Leadwright storage needs attention. Check the configured location and migration status." }; }
    const candidate = path.join(leadsRoot, "daemon-config.json");
    if (exists(candidate)) configPath = candidate;
  }
  if (configPath === undefined) return { ok: true, dir: fallback };

  let config: unknown;
  try {
    config = JSON.parse(read(configPath, "utf8"));
  } catch {
    return { ok: false, reason: "config_unreadable", message: "the Leadwright daemon config cannot be read or parsed" };
  }
  const dir = typeof config === "object" && config !== null ? (config as { secretsDir?: unknown }).secretsDir : undefined;
  if (dir === undefined) return { ok: true, dir: fallback };
  if (typeof dir !== "string" || !path.isAbsolute(dir)) {
    return { ok: false, reason: "secrets_dir_invalid", message: "the daemon config's secretsDir is not an absolute path" };
  }
  return { ok: true, dir };
}

/** Reads and checks `operator.secret`. Never throws, never caches. */
export function readOperatorSecret(deps: OperatorSecretDeps = {}): OperatorSecretResult {
  return readLeadwrightSecretFile(OPERATOR_SECRET_FILE, "operator secret", deps);
}

/**
 * Reads one of the two credential files of the secrets contract
 * (`operator.secret`, `daemon.token`, WU 4A1) from the folder in effect.
 * Same rules for both: a missing, unreadable or malformed file denies.
 */
export function readLeadwrightSecretFile(fileName: string, label: string, deps: OperatorSecretDeps = {}): OperatorSecretResult {
  const dir = resolveSecretsDir(deps);
  if (!dir.ok) return dir;
  const file = path.join(dir.dir, fileName);
  let raw: string;
  try {
    raw = (deps.readFileSync ?? realReadFileSync)(file, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "EACCES" || code === "EPERM") {
      const account = (deps.username ?? (() => os.userInfo().username))();
      return { ok: false, reason: "permission", message: `${file} cannot be opened by the account ${account}` };
    }
    return { ok: false, reason: "missing", message: `the Leadwright ${label} is not set up (run leadwright secrets init)` };
  }
  const value = raw.endsWith("\r\n") ? raw.slice(0, -2) : raw.endsWith("\n") ? raw.slice(0, -1) : raw;
  if (!SECRET_RE.test(value)) {
    return { ok: false, reason: "malformed", message: `the Leadwright ${label} file holds something other than one secret` };
  }
  return { ok: true, secret: value };
}
