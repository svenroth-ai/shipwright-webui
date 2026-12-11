/*
 * Codextender launch-command builder (Codextender integration spec Part B.2,
 * `C:\01_Development\shipwright\Spec\codextender-integration.md`).
 *
 * Sibling of `launcher-codex.ts`, but structurally different from it:
 * Codextender never changes the DRIVING BINARY (`claude` stays `claude` —
 * only `ANTHROPIC_BASE_URL`/`ANTHROPIC_MODEL` re-point it at a local
 * LiteLLM proxy that talks to a Codex-plan subscription). So instead of
 * re-implementing session/resume/name/plugin-dir argv logic the way
 * `launcher-codex.ts` does for the genuinely different `codex` CLI, this
 * module REUSES the already-built plain-Claude `CopyCommandForms` for this
 * task (identical to what an ordinary Claude-runtime launch would produce)
 * and prepends a per-shell env-var prefix ahead of the `claude` invocation
 * itself — the exact insertion point `buildCdPrefix` (pure, exported from
 * `launcher.ts`) lets us locate by exact string match, no regex guessing.
 *
 * "webui never spawns a process, only builds a string" (CLAUDE.md rule 1)
 * holds identically to every other launcher in this directory.
 */

import { unlinkSync } from "node:fs";

import {
  buildCodextenderEnvCleanupSuffix,
  buildCodextenderEnvPrefix,
  writeCodextenderAuthTokenFile,
} from "./launcher-codextender-env.js";
import { buildCdPrefix, type CopyCommandForms } from "./launcher.js";
import { qPs, qCmd, qPosix } from "./shell-quote.js";

/**
 * Resolves the bearer token sent to the local Codextender proxy from
 * `process.env.CODEXTENDER_AUTH_TOKEN` — a validated configuration/
 * environment value, never a value baked into this source (PR-review
 * BLOCK, iterate-2026-09-23, second round: a hardcoded fallback here read
 * as an unconditional credential regardless of its actual local-only,
 * non-secret nature). Returns `undefined` when unset or blank; every
 * caller must treat that as "Codextender isn't configured on this machine"
 * and fail closed (`codextenderAuthTokenMissingError`) rather than send an
 * empty/placeholder token.
 */
export function resolveCodextenderAuthToken(): string | undefined {
  const fromEnv = process.env.CODEXTENDER_AUTH_TOKEN?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : undefined;
}

/** Matches `codextender`'s own CLI default (`codextender --port 4000`
 *  exposes `gpt-6-sol` as alias `sol` unless told otherwise). */
export const DEFAULT_CODEXTENDER_MODEL_ALIAS = "sol";

export interface CodextenderLaunchArgs {
  cwd: string;
  /** `http://127.0.0.1:<codextenderPort>` — built by the caller from the
   *  `codextenderPort` global setting. */
  baseUrl: string;
  /** The Codextender model alias (Part A — "no closed enum", free text,
   *  reuses the existing `codexImplementationModel` launch-body field).
   *  Defaults to `DEFAULT_CODEXTENDER_MODEL_ALIAS` when omitted. */
  model?: string;
  /**
   * Resolved via `resolveCodextenderAuthToken()` by the caller — this
   * function has no built-in default and never resolves it itself, so a
   * caller that skips the "is Codextender configured?" preflight gets a
   * TypeScript error here, not a silently-sent empty/placeholder token.
   */
  authToken: string;
  /**
   * The Codextender model's real context window in tokens, resolved by the
   * caller from the proxy's own `/v1/models` `max_input_tokens` field
   * (`resolveCodextenderMaxContextTokens` in `codextender-proxy-probe.ts`) —
   * operator finding, 2026-09-26: Claude Code assumes a 200K window for any
   * model id it doesn't recognize and over-compacts against that wrong
   * ceiling long before the real ~1.05M-token Codex window is anywhere near
   * full. `undefined` (probe failed, alias unknown, or field absent) leaves
   * `CLAUDE_CODE_MAX_CONTEXT_TOKENS` unset — the safe fallback is Claude
   * Code's own 200K default, never a number guessed here.
   */
  maxContextTokens?: number;
  /**
   * The already-built plain-Claude commands for THIS task (same
   * session-id/resume/name/plugin-dir/slash-command shape an ordinary
   * Claude-runtime launch of this task would produce) — the chokepoint's
   * own Claude-fallback `commands`, computed before it decides to override
   * for a Codex-runtime task.
   */
  claudeCommands: CopyCommandForms;
  /** Do not add auto mode to a claim-authorized executor's command. */
  claimAuthorized?: boolean;
}

/**
 * Doubt-review HIGH — `args.cwd` is caller-supplied (`task.cwd` at the
 * launch chokepoint and the fork route; `applyActionSubstitutionBranch`'s
 * custom-action commands are built from `project.path` instead, which can
 * legitimately diverge from `task.cwd`, e.g. a worktree-based task). When
 * `args.claudeCommands` was built from a DIFFERENT cwd than `args.cwd`,
 * the exact-string cd-prefix match below fails, and silently falling
 * through to prepend a second, possibly-wrong `cd`/`Set-Location` ahead of
 * the original produced a command that could abort outright (PowerShell's
 * `-ErrorAction Stop` on a nonexistent `args.cwd`) or silently launch in
 * the wrong directory. Thrown instead, so a caller surfaces this as an
 * actionable error rather than an auto-executed command that mysteriously
 * fails or does the wrong thing.
 */
export class CodextenderCwdMismatchError extends Error {
  constructor(cwd: string) {
    super(
      `buildCodextenderCommands: claudeCommands' embedded cd-prefix does not ` +
        `match args.cwd (${cwd}) — this task's plain-Claude commands appear ` +
        "to have been built from a different working directory.",
    );
    this.name = "CodextenderCwdMismatchError";
  }
}

export function buildCodextenderCommands(args: CodextenderLaunchArgs): CopyCommandForms {
  // PR-review preflight fix (round 8, iterate-2026-09-23) — the bearer token
  // itself never appears in any of the three command strings below; only
  // this file's PATH does. See `writeCodextenderAuthTokenFile`'s doc comment
  // for why a temp file replaces the literal-value approach round 7's
  // env-cleanup fix alone didn't fully address.
  const tokenFilePath = writeCodextenderAuthTokenFile(args.authToken);
  try {
    return {
      powershell: injectEnvPrefix(args, "powershell", qPs, tokenFilePath),
      cmd: injectEnvPrefix(args, "cmd", qCmd, tokenFilePath),
      posix: injectEnvPrefix(args, "posix", qPosix, tokenFilePath),
    };
  } catch (err) {
    // A cwd mismatch (below) throws before any command is returned for the
    // caller to run/clean up itself — without this, the token file written
    // above would be orphaned on every mismatch, not just a killed pty.
    unlinkSync(tokenFilePath);
    throw err;
  }
}

export class CodextenderCommandContractError extends Error {}

// Decode only lexical quoting for comparison. Never evaluate expansions or
// rebuild prompt arguments from the decoded words.
function decodeOptionWord(word: string, shell: keyof CopyCommandForms): string {
  if (shell === "cmd") {
    return word.replace(/\\*"/g, (part) => {
      const slashes = part.length - 1;
      return "\\".repeat(Math.floor(slashes / 2)) + (slashes % 2 ? '"' : "");
    });
  }
  if (shell === "powershell") {
    return word.replace(/'(?:''|[^'])*'|"(?:`.|[^"`])*"|`./g, (part) => {
      if (part.startsWith("`")) return part;
      const text = part.slice(1, -1);
      return part.startsWith("'") ? text.replace(/''/g, "'") : text;
    });
  }
  return word.replace(/'[^']*'|"(?:\\.|[^"\\])*"|\\./g, (part) => {
    if (part.startsWith("\\")) return part.slice(1);
    const text = part.slice(1, -1);
    return part.startsWith("'") ? text : text.replace(/\\([$`"\\])/g, "$1");
  });
}

// This is a direct, single-line invocation contract, not a shell interpreter.
function withCodextenderAutoMode(command: string, shell: keyof CopyCommandForms): string {
  if (/[\r\n]/.test(command)) {
    throw new CodextenderCommandContractError("Codextender requires a single-line Claude command in the project action template.");
  }
  const head = /^[ \t]*(?:&[ \t]*)?(?:claude(?:\.exe)?|"claude(?:\.exe)?"|'claude(?:\.exe)?')(?=[ \t]|$)/i.exec(command)?.[0];
  if (!head) {
    throw new CodextenderCommandContractError("Codextender requires a direct Claude command in the project action template.");
  }
  const rest = command.slice(head.length);
  const word = shell === "cmd"
    ? /[ \t]*((?:"(?:\\.|[^"\\])*"|[^\s";&|<>])+)/y
    : shell === "powershell"
      ? /[ \t]*((?:'(?:''|[^'])*'|"(?:`.|[^"`])*"|`.|[^\s'"`;&|<>])+)/y
      : /[ \t]*((?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s'"\\;&|<>])+)/y;
  const tokens: string[] = [];
  const argv = rest.trimEnd();
  while (word.lastIndex < argv.length) {
    const match = word.exec(argv);
    if (!match || match[1].startsWith("#")) {
      throw new CodextenderCommandContractError("Codextender requires one direct Claude command without shell operators in the project action template.");
    }
    tokens.push(decodeOptionWord(match[1], shell));
  }
  const modes: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "--") break;
    if (token === "--permission-mode") modes.push(tokens[++i] ?? "");
    else if (token.startsWith("--permission-mode=")) modes.push(token.slice("--permission-mode=".length));
    // These launcher options take a value, even when it looks like a flag.
    else if (["--session-id", "--resume", "--name", "-n", "--add-dir", "--plugin-dir", "--tools"].includes(token)) i++;
  }
  if (modes.length > 1 || (modes.length === 1 && modes[0] !== "auto")) {
    throw new CodextenderCommandContractError("Codextender requires auto permission mode. Remove the conflicting --permission-mode from the project action template.");
  }
  // Action templates are shared across shells. Normalize a quoted bare
  // program with PowerShell's call operator to the other shells' syntax.
  const quotedWindowsProgram = /['"]claude(?:\.exe)?['"]$/i.test(head);
  let program = head;
  if (shell === "powershell" && quotedWindowsProgram && !head.includes("&")) {
    program = "& " + head;
  } else if (shell !== "powershell" && head.includes("&")) {
    program = head.replace(/&[ \t]*/, "");
  }
  if (shell === "cmd") program = program.replace(/'((?:claude)(?:\.exe)?)'$/i, '"$1"');
  return program + (modes.length ? "" : " --permission-mode auto") + rest;
}

function injectEnvPrefix(
  args: CodextenderLaunchArgs,
  shellForm: "powershell" | "cmd" | "posix",
  q: (v: string) => string,
  tokenFilePath: string,
): string {
  const cdPrefix = buildCdPrefix(shellForm, args.cwd);
  const full = args.claudeCommands[shellForm];
  if (!full.startsWith(cdPrefix)) {
    throw new CodextenderCwdMismatchError(args.cwd);
  }
  const rest = full.slice(cdPrefix.length);
  const invocation = args.claimAuthorized ? rest : withCodextenderAutoMode(rest, shellForm);
  return (
    cdPrefix +
    buildCodextenderEnvPrefix(args, q, shellForm, tokenFilePath) +
    invocation +
    buildCodextenderEnvCleanupSuffix(shellForm, q, tokenFilePath)
  );
}
