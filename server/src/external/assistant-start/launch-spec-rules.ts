/*
 * launch-spec-rules.ts — the permission-rule grammar of `allowedTools` in
 * Leadwright's `task-launch-spec` reply, contract version 2 (wake-session
 * WU 4, FR-01.78; Leadwright origin/main 4a927cc, unit 2B, brief 4.1).
 *
 * Under version 1 `allowedTools` held plain tool names. Under version 2 a
 * task, skill-check or wake session gets RULES, and no bare `Bash`, `Write` or
 * `Edit`:
 *
 *   Bash(lwcli *)           the one shell command a session may run (the gate
 *                           rewrites `lwcli` to the launch's own shim);
 *   Write(<folder>/**)      a file tool on ONE folder, forward slashes, an
 *   Edit(<folder>/**)       absolute path, no `..`, no wildcard in the path;
 *   Read, Glob, Grep, Skill, Task, Agent, WebFetch, WebSearch
 *                           plain names (the read side is fenced by Leadwright's
 *                           hooks, not by a rule here).
 *
 * The WebUI trusts none of it blindly (the start route passes the list to the
 * CLI as the session's allow list): every entry must be one of those shapes,
 * and a Write/Edit folder must be the assistant's own working folder or one of
 * its `writeRoots` in leadwright.json, so a reply that widened the perimeter
 * (another folder, a bare Bash) is refused before anything starts. Every
 * refusal names the entry.
 */

import path from "node:path";

const PLAIN_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const RULE_RE = /^([A-Za-z][A-Za-z0-9_]*)\(([\s\S]*)\)$/;
/** A tool with a rule form: never allowed bare, because a bare rule allows every call. */
const NEVER_BARE = new Set(["Bash", "Write", "Edit", "MultiEdit", "PowerShell", "NotebookEdit"]);
// C0, DEL, C1 controls and the line/paragraph separators (written as escapes).
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const MAX_RULE_CHARS = 1_000;

export const BASH_RULE = "Bash(lwcli *)";

export interface RuleFolders {
  /** The folders a Write or Edit rule may name: the own working folder (plain and real) and the assistant's `writeRoots`. */
  allowed: readonly string[];
  same: (a: string, b: string) => boolean;
}

export type RulesCheck = { ok: true; rules: string[] } | { ok: false; problem: string };

function folderProblem(rule: string, folder: string, folders: RuleFolders): string | null {
  if (!folder.endsWith("/**")) return `allowedTools holds '${rule}', which is not a rule on one folder (<folder>/**)`;
  const base = folder.slice(0, -3);
  if (base === "" || CONTROL_RE.test(base) || /[\\*?()[\]{}]/.test(base)) return `allowedTools holds '${rule}', whose folder is not a plain forward-slash path`;
  if (!path.isAbsolute(base) || base.split("/").includes("..")) return `allowedTools holds '${rule}', whose folder is not absolute or climbs out with '..'`;
  if (!folders.allowed.some((f) => folders.same(base, f))) return `allowedTools holds '${rule}', a folder that is neither the assistant's working folder nor one of its writeRoots`;
  return null;
}

/** Checks every `allowedTools` entry; returns the list unchanged when each is an admitted shape. */
export function checkAllowedRules(value: unknown, folders: RuleFolders): RulesCheck {
  if (!Array.isArray(value) || value.length === 0) return { ok: false, problem: "allowedTools is not a non-empty list" };
  const rules: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || entry === "" || entry.length > MAX_RULE_CHARS || CONTROL_RE.test(entry)) return { ok: false, problem: `allowedTools holds '${String(entry).slice(0, 80)}', which is not a plain one-line rule` };
    if (PLAIN_RE.test(entry)) {
      if (NEVER_BARE.has(entry)) return { ok: false, problem: `allowedTools holds a bare '${entry}', which would allow every call; contract version 2 lists a rule such as ${BASH_RULE}` };
      rules.push(entry);
      continue;
    }
    const m = RULE_RE.exec(entry);
    if (m === null) return { ok: false, problem: `allowedTools holds '${entry.slice(0, 80)}', which is neither a tool name nor a Tool(rule)` };
    const [, tool, spec] = m as unknown as [string, string, string];
    if (tool === "Bash") {
      if (entry !== BASH_RULE) return { ok: false, problem: `allowedTools holds '${entry.slice(0, 80)}', but the one shell rule is ${BASH_RULE}` };
    } else if (tool === "Write" || tool === "Edit") {
      const problem = folderProblem(entry, spec, folders);
      if (problem !== null) return { ok: false, problem };
    } else {
      return { ok: false, problem: `allowedTools holds a rule for '${tool}', which contract version 2 does not use` };
    }
    rules.push(entry);
  }
  return { ok: true, rules };
}
