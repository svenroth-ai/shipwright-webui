/*
 * core/launcher-argv.ts — the ONE argument model of a Claude Code launch,
 * shared by the terminal command strings (core/launcher.ts renders it per
 * shell) and the chat engine's argv array (chat/chat-argv.ts), so session id,
 * resume, fork, name and plugin-dir rules cannot drift between the two
 * (FR-01.86, E-2). Split out of launcher.ts; behaviour unchanged.
 */

export interface LaunchArgs {
  sessionUuid: string;
  cwd: string;
  resume?: boolean;
  fork?: boolean;
  parentSessionUuid?: string;
  pluginDirs?: string[];
  /**
   * Optional task title forwarded to Claude as `-n, --name <title>`.
   * Pre-seeds the session's display name (prompt box, /resume picker,
   * terminal title). Empty / omitted → no `--name` flag emitted (Claude
   * generates its own title).
   *
   * Embedded newlines are rejected with a thrown error — they break the
   * single-line copy-paste flow and can hide injected commands inside
   * the quoted string.
   */
  title?: string;
  /**
   * iterate/multi-session-run-orchestrator-v2 — Optional trailing slash
   * command (e.g. `/shipwright-build`). Emitted as a quoted positional
   * argument AFTER all flags, matching the framework's launch contract:
   *   claude --session-id <uuid> --add-dir <root> --name '...' '/shipwright-<phase>'
   *
   * Validated against SLASH_COMMAND_PATTERN at the route layer; the
   * launcher itself just escapes per shell. Newlines / control chars
   * are rejected here as defense-in-depth.
   */
  slashCommand?: string;
  /**
   * FR-04.22 permission perimeter (iterate-2026-09-06-claim-launch-
   * permission-perimeter) — emitted as `--tools <names>` when non-empty.
   * ONLY set by a caller that has independently established this launch is
   * claim-authorized (see `external/launch/claim-executor-permissions.ts`);
   * a plain human/manual launch never sets this field, so its command
   * string is byte-identical to before this change. Genuinely restricts
   * the spawned process's function set (verified live) — NOT the same as
   * `--allowed-tools`, which only pre-approves combos without removing
   * anything.
   */
  toolsAllowlist?: readonly string[];
  /**
   * FR-04.22 permission perimeter — emitted as `--permission-mode <mode>`
   * alongside `toolsAllowlist`. See `claimExecutorLaunchOverrides()` for
   * the verified value and why.
   */
  permissionMode?: string;
}


export interface Argv {
  sessionUuid: string;
  cwd: string;
  resume: boolean;
  fork: boolean;
  parentSessionUuid?: string;
  pluginDirs: string[];
  title?: string;
  slashCommand?: string;
  toolsAllowlist: string[];
  permissionMode?: string;
}

export function buildArgv(args: LaunchArgs): Argv {
  const title = normalizeTitle(args.title);
  const slashCommand = normalizeSlashCommand(args.slashCommand);
  return {
    sessionUuid: args.sessionUuid,
    cwd: args.cwd,
    resume: Boolean(args.resume),
    fork: Boolean(args.fork),
    parentSessionUuid: args.parentSessionUuid,
    pluginDirs: args.pluginDirs ?? [],
    title,
    slashCommand,
    toolsAllowlist: [...(args.toolsAllowlist ?? [])],
    permissionMode: args.permissionMode,
  };
}

/**
 * Trim outer whitespace and reject embedded newlines. Returns undefined
 * for empty / whitespace-only input so callers can skip emitting `--name`.
 */
export function normalizeTitle(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  if (/[\r\n]/.test(raw)) {
    throw new Error("Title cannot contain newlines (would break the single-line copy-paste flow).");
  }
  const trimmed = raw.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * Reject newlines / NUL / other control chars in slash commands; the route
 * layer additionally validates against the strict
 * `^/shipwright-(project|design|plan|build|test|security|changelog|deploy)$`
 * regex. Belt-and-suspenders.
 */
function normalizeSlashCommand(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) {
      throw new Error("slashCommand cannot contain control characters.");
    }
  }
  const trimmed = raw.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * Emit `--session-id <uuid>` only when the launch needs to PRE-BIND a new
 * UUID — i.e. fresh starts and forks. The resume path identifies the
 * session via `--resume <uuid>`; combining `--session-id` with `--resume`
 * (without `--fork-session`) is rejected by Claude CLI 2.1.x with
 * "--session-id can only be used with --continue or --resume if
 * --fork-session is also specified."
 */
export function appendSessionFlags(a: Argv, parts: string[], q: (v: string) => string): void {
  if (a.resume && !a.fork) return;
  parts.push("--session-id", q(a.sessionUuid));
}

export function appendResumeFork(a: Argv, parts: string[], q: (v: string) => string): void {
  if (a.fork) {
    // fork-session starts a new session derived from a parent; requires a parent UUID.
    if (!a.parentSessionUuid) {
      throw new Error("fork=true requires parentSessionUuid");
    }
    parts.push("--resume", q(a.parentSessionUuid), "--fork-session");
  } else if (a.resume) {
    parts.push("--resume", q(a.sessionUuid));
  }
}

export function appendName(a: Argv, parts: string[], q: (v: string) => string): void {
  if (a.title) parts.push("--name", q(a.title));
}

export function appendSlashCommand(
  a: Argv,
  parts: string[],
  q: (v: string) => string,
): void {
  if (a.slashCommand) parts.push(q(a.slashCommand));
}


/**
 * The launch flags as plain argv tokens (no quoting: a spawn argv array, no shell), in the same order the
 * command strings use: session flags, `--add-dir`, resume/fork, `--name`, one `--plugin-dir` per directory.
 */
export function launchFlagTokens(a: Argv): string[] {
  const identity = (v: string): string => v;
  const parts: string[] = [];
  appendSessionFlags(a, parts, identity);
  parts.push("--add-dir", a.cwd);
  appendResumeFork(a, parts, identity);
  appendName(a, parts, identity);
  for (const d of a.pluginDirs) parts.push("--plugin-dir", d);
  return parts;
}
