/*
 * External-launch copy-command generator.
 *
 * Produces per-shell command strings for the user to paste. Webui does
 * NOT spawn claude; the user runs it themselves so that subscription-auth,
 * plugin-dir discovery, and terminal UX stay Anthropic's problem.
 *
 * Three forms are produced regardless of host OS so the UI can offer
 * the right button set. PoC check G proved all three run cleanly across
 * real PowerShell / cmd.exe / bash with a `"AI Backup - Documents"` path.
 *
 * Terminal / VSCode / Desktop launchers are explicitly deferred to v2+
 * (variant-a narrow scope). The `LaunchAdapter` shape is kept so Sub-iterate
 * 2 can plug implementations in without rewiring callers.
 */

import { qPs, qCmd, qPosix, toPosixPath } from "./shell-quote.js";
import { appendPermissionPerimeter } from "./launcher-permission-flags.js";
import { appendName, appendResumeFork, appendSessionFlags, appendSlashCommand, buildArgv, type Argv, type LaunchArgs } from "./launcher-argv.js";

export type { LaunchArgs } from "./launcher-argv.js";

export interface CopyCommandForms {
  powershell: string;
  cmd: string;
  posix: string;
}


export interface LaunchResult {
  /** Always populated; the user's fallback. */
  commands: CopyCommandForms;
  /** Future: terminal spawn pid, VSCode binding token, etc. */
  launcherUsed: "copy";
}

export type LaunchAdapter = (args: LaunchArgs) => Promise<LaunchResult> | LaunchResult;

export function buildCopyCommands(args: LaunchArgs): CopyCommandForms {
  const parts = buildArgv(args);
  return {
    powershell: renderPowershell(parts),
    cmd: renderCmd(parts),
    posix: renderPosix(parts),
  };
}

/**
 * 2026-04-23 — iterate-20260423-resume-cwd-prefix.
 *
 * Shared shell-specific cd-prefix helper, used by both the legacy
 * `buildCopyCommands` path (Resume / Fork / plain Launch fallback) and
 * the `substitutePlaceholders` `{cd.prefix}` placeholder in
 * actions-substitute.ts. Both surfaces emit identical output so a user
 * pasting a Resume link and a user pasting a Launch link both set cwd
 * the same way before invoking claude.
 *
 * Per-shell expansion:
 *   PowerShell → `Set-Location <escaped> -ErrorAction Stop; ` (PS5 lacks
 *                `&&`; `-ErrorAction Stop` upgrades the otherwise
 *                non-terminating Set-Location error to a terminating one
 *                so a wrong path surfaces as a clean cd failure rather
 *                than a confusing missing-config error from the skill).
 *   cmd.exe    → `cd /d <escaped> && ` (`/d` also changes drive letter).
 *   POSIX      → `cd <escaped> && ` (standard short-circuit).
 *
 * Empty cwd → empty string. The pasted command degrades to current
 * behaviour (runs in whatever cwd the terminal had) instead of producing
 * a syntactically broken prefix.
 *
 * Security: uses the same `qPs/qCmd/qPosix` escapers as the rest of the
 * module. Trailing-backslash-before-quote caveat from `qCmd` (line 185)
 * still applies — directory-picker paths can't end on `\` in practice.
 */
export function buildCdPrefix(shellForm: "powershell" | "cmd" | "posix", cwd: string): string {
  if (!cwd) return "";
  if (shellForm === "powershell") {
    return `Set-Location ${qPs(cwd)} -ErrorAction Stop; `;
  }
  if (shellForm === "cmd") {
    return `cd /d ${qCmd(cwd)} && `;
  }
  return `cd ${qPosix(toPosixPath(cwd))} && `;
}

export const copyLauncher: LaunchAdapter = (args) => ({
  commands: buildCopyCommands(args),
  launcherUsed: "copy",
});

// ---------- internal ----------

function renderPowershell(a: Argv): string {
  const parts: string[] = ["claude"];
  appendSessionFlags(a, parts, qPs);
  appendPermissionPerimeter(a, parts, qPs);
  parts.push("--add-dir", qPs(a.cwd));
  appendResumeFork(a, parts, qPs);
  appendName(a, parts, qPs);
  for (const d of a.pluginDirs) {
    parts.push("--plugin-dir", qPs(d));
  }
  appendSlashCommand(a, parts, qPs);
  return buildCdPrefix("powershell", a.cwd) + "& " + parts.join(" ");
}

function renderCmd(a: Argv): string {
  const parts: string[] = ["claude"];
  appendSessionFlags(a, parts, qCmd);
  appendPermissionPerimeter(a, parts, qCmd);
  parts.push("--add-dir", qCmd(a.cwd));
  appendResumeFork(a, parts, qCmd);
  appendName(a, parts, qCmd);
  for (const d of a.pluginDirs) {
    parts.push("--plugin-dir", qCmd(d));
  }
  appendSlashCommand(a, parts, qCmd);
  return buildCdPrefix("cmd", a.cwd) + parts.join(" ");
}

function renderPosix(a: Argv): string {
  const cwd = toPosixPath(a.cwd);
  const plugins = a.pluginDirs.map(toPosixPath);
  const parts: string[] = ["claude"];
  appendSessionFlags(a, parts, qPosix);
  appendPermissionPerimeter(a, parts, qPosix);
  parts.push("--add-dir", qPosix(cwd));
  appendResumeFork(a, parts, qPosix);
  appendName(a, parts, qPosix);
  for (const d of plugins) {
    parts.push("--plugin-dir", qPosix(d));
  }
  appendSlashCommand(a, parts, qPosix);
  // Prefix uses raw cwd; buildCdPrefix does its own toPosixPath conversion.
  return buildCdPrefix("posix", a.cwd) + parts.join(" ");
}

// --- shell-specific escaping ---
//
// The per-shell quoters (qPs / qCmd / qPosix / toPosixPath) live in
// `shell-quote.ts` (extracted to keep this file under the LOC limit). They are
// re-exported here so `actions-substitute.ts` and other callers keep importing
// them from `./launcher.js`. The shell-escape discipline is the security
// boundary for command-template substitution (plan.md § 2.2).
export { qPs, qCmd, qPosix, toPosixPath } from "./shell-quote.js";

