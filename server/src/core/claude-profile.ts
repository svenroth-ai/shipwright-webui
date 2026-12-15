import { homedir } from "node:os";
import path from "node:path";

type Env = Record<string, string | undefined>;

const DRIVE = /^[A-Za-z]:[\\/]/;
const UNC = /^[\\/]{2}[^\\/?.][^\\/]*[\\/]+[^\\/]+/;

/** Returns the normalized absolute CLAUDE_CONFIG_DIR, undefined if unset/blank, throws if invalid. */
export function configuredClaudeProfile(env: Env): string | undefined {
  const raw = env.CLAUDE_CONFIG_DIR?.trim();
  if (!raw) return undefined;
  const ok =
    !raw.includes("\0") &&
    (path.sep === "\\" ? DRIVE.test(raw) || UNC.test(raw) : raw.startsWith("/"));
  if (!ok) {
    throw new Error("Invalid CLAUDE_CONFIG_DIR: expected an absolute local or UNC path without NUL characters");
  }
  return path.resolve(raw);
}

export function claudeProfileRoot(
  env: Env = process.env,
  home: () => string = homedir,
): string {
  return configuredClaudeProfile(env) ?? path.resolve(home(), ".claude");
}
