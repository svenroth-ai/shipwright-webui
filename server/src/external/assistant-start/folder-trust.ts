/*
 * folder-trust.ts — is the assistant's working folder trusted by Claude Code?
 * (assistant-sessions WU 4A1; spike WU S, question 1).
 *
 * Measured on CLI 2.1.332: a fresh working folder opens Claude Code's trust
 * dialog with "No, exit" preselected, and trust is inherited from a trusted
 * parent folder. A session started server-side into that dialog never gets
 * its first turn, so the start is refused unless the folder or one of its
 * parents (for example `<leadsRoot>`) is trusted; the message tells the
 * operator to trust the leads folder once.
 *
 * Where the CLI keeps trust (read-only here, never written): the `projects`
 * map of `~/.claude.json` (`$CLAUDE_CONFIG_DIR/.claude.json` when that is
 * set), keyed by folder with forward slashes, each entry with
 * `hasTrustDialogAccepted`. Keys differ in drive-letter case on Windows, so the
 * comparison is case-insensitive there. A file that cannot be read or parsed
 * counts as "not trusted" (fail closed). This is a pre-check of the CLI's own
 * behaviour, not a boundary: the CLI still decides when it starts.
 */
import { readFileSync as realReadFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { configuredClaudeProfile } from "../../core/claude-profile.js";

export interface FolderTrustDeps {
  readFileSync?: (p: string, enc: "utf8") => string;
  env?: Record<string, string | undefined>;
  homedir?: () => string;
  platform?: NodeJS.Platform;
}

export type FolderTrust = { trusted: true; by: string } | { trusted: false; reason: string };

function claudeJsonPath(deps: FolderTrustDeps): string {
  const dir = configuredClaudeProfile(deps.env ?? process.env);
  return path.join(dir ?? (deps.homedir ?? os.homedir)(), ".claude.json");
}

function normalise(p: string, platform: NodeJS.Platform): string {
  const forward = p.replace(/\\/g, "/").replace(/\/+$/, "");
  return platform === "win32" ? forward.toLowerCase() : forward;
}

/** The folder itself and every parent, nearest first. */
function selfAndParents(folder: string): string[] {
  const out: string[] = [];
  let current = path.resolve(folder);
  for (;;) {
    out.push(current);
    const parent = path.dirname(current);
    if (parent === current) return out;
    current = parent;
  }
}

/** Load once when inspecting the root and several assistant work folders. */
export function folderTrustLookup(deps: FolderTrustDeps = {}, allowMissing = false): ((folder: string) => FolderTrust) | undefined {
  const platform = deps.platform ?? process.platform;
  let projects: Record<string, unknown>;
  try {
    const file = claudeJsonPath(deps);
    const parsed: unknown = JSON.parse((deps.readFileSync ?? realReadFileSync)(file, "utf8"));
    const map = typeof parsed === "object" && parsed !== null ? (parsed as { projects?: unknown }).projects : undefined;
    projects = typeof map === "object" && map !== null && !Array.isArray(map) ? (map as Record<string, unknown>) : {};
  } catch (error) {
    if (!allowMissing || (error as NodeJS.ErrnoException).code !== "ENOENT") return undefined;
    projects = {};
  }
  const accepted = new Map<string, string>();
  for (const [key, entry] of Object.entries(projects)) {
    if (typeof entry === "object" && entry !== null && (entry as { hasTrustDialogAccepted?: unknown }).hasTrustDialogAccepted === true) {
      accepted.set(normalise(key, platform), key);
    }
  }
  return (folder) => {
    for (const candidate of selfAndParents(folder)) {
      const hit = accepted.get(normalise(candidate, platform));
      if (hit !== undefined) return { trusted: true, by: hit };
    }
    return { trusted: false, reason: "neither the working folder nor a folder above it is trusted in Claude Code" };
  };
}

export function checkFolderTrust(folder: string, deps: FolderTrustDeps = {}): FolderTrust {
  return folderTrustLookup(deps)?.(folder)
    ?? { trusted: false, reason: "Claude Code's settings file (.claude.json) could not be read" };
}
