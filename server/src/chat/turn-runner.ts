/*
 * turn-runner.ts — SPIKE (Shipwright 2.0 turn port): run ONE author turn to its end on the chat engine, unattended
 * and as strictly as the core (shipwright2.0 tools/sw_loop.py), while the session stays one a person can speak into.
 *
 * Reused, not copied: the Claude driver (launch args, encoders, reader), ChatSession (the same message path a chat
 * uses), ChatProcess (pipes, line split, tree kill), the chat child's environment. No browser, no WebSocket.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

import { buildChatEnv, toSpawnEnv } from "./chat-env.js";
import { chooseCli } from "./chat-cli.js";
import { claudeDriver } from "./chat-driver-claude.js";
import type { ChatDeps } from "./chat-deps.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatProcess, realSpawn, type ChatChild, type ChatSpawnFn } from "./chat-process.js";
import { ChatSession } from "./chat-session.js";
import type { ChatMode } from "./chat-types.js";

export interface PermissionSet {
  tools: string;
  allowed: readonly string[];
  denied: readonly string[];
}

/** The core's author set, verbatim from sw_loop.py (CLAUDE_ALLOWED / CLAUDE_DENIED / --tools). */
export const CORE_PERMISSIONS: PermissionSet = {
  tools: "Read,Edit,Write,Grep,Glob,Bash",
  allowed: [
    "Edit(/**)",
    ...["python -m sw", "python -m unittest", "python -m ruff", "git status", "git diff", "git log", "git show",
      "git rev-parse", "git add", "git commit", "git mv", "git rm", "git merge"].map((c) => `Bash(${c} *)`),
  ],
  denied: ["deliver", "resume", "loop", "campaign"].map((a) => `Bash(python -m sw ${a} *)`),
};

export interface TurnRequest {
  client: "claude";
  folder: string;
  /** null: a new conversation. */
  session: string | null;
  prompt: string;
  model: string;
  permissions: PermissionSet;
  deadlineMs: number;
}

export interface TurnUsage { input: number | null; cachedInput: number | null; output: number | null }

export interface TurnEvidence {
  ok: boolean;
  /** The client's result subtype; null when the turn produced none. */
  subtype: string | null;
  sessionId: string | null;
  usage: TurnUsage | null;
  /** Why the turn is not ok. */
  failure: string | null;
  /** Messages given with say() that the client never started on. */
  undelivered: string[];
  /** Tool requests the client put to us, all declined. */
  declined: string[];
}

export interface TurnHandle {
  started: Promise<string>;
  done: Promise<TurnEvidence>;
  /** A further message while the turn runs; false when the turn can no longer take one. */
  say(text: string): boolean;
  stop(): Promise<TurnEvidence>;
}

export interface TurnOptions {
  spawn?: ChatSpawnFn;
  /** Program override for tests. */
  cli?: { file: string; prefix: string[] };
  env?: NodeJS.ProcessEnv;
  /** Every line the client printed, as it came (diagnostics). */
  onRawLine?(line: string): void;
  onSpawn?(info: { pid: number | undefined; argv: string[] }): void;
}

const STRICT_FLAGS = ["--setting-sources", "project", "--strict-mcp-config"];
const DECLINE = "Unattended step: this tool call is outside the permission set and nobody will approve it.";

function turnEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = toSpawnEnv(buildChatEnv(source));
  for (const key of Object.keys(env)) {
    if (/^(ANTHROPIC_|CLAUDE_CODE_USE_)/i.test(key)) delete env[key];
  }
  return env;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** The core's counting: input includes both cache figures (sw_usage.py). */
function usageOf(raw: unknown): TurnUsage {
  const u = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const inputs = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map(count);
  return {
    input: inputs.every((n) => n !== null) ? (inputs as number[]).reduce((a, b) => a + b, 0) : null,
    cachedInput: inputs[2],
    output: count(u.output_tokens),
  };
}

export function runTurn(request: TurnRequest, options: TurnOptions = {}): TurnHandle {
  const sessionExists = request.session !== null;
  const expected = request.session ?? randomUUID();
  let sessionId: string | null = null;
  let failure: string | null = null;
  let finished = false;
  let starts = 0;
  const results: Record<string, unknown>[] = [];
  const declined: string[] = [];
  let lastByte = "\n";
  /** say() messages the client has not started on, by the id it names them with. */
  const waiting = new Map<string, string>();
  /** The process was ended on purpose after a good result; what it prints or exits with after that is not judged. */
  let cut = false;
  let announce: (id: string) => void = () => undefined;
  let refuseStart: (err: Error) => void = () => undefined;
  const started = new Promise<string>((resolve, reject) => { announce = resolve; refuseStart = reject; });
  started.catch(() => undefined);

  const refused = (why: string): TurnHandle => {
    const evidence: TurnEvidence = { ok: false, subtype: null, sessionId: null, usage: null, failure: why, undelivered: [], declined };
    refuseStart(new Error(why));
    return { started, done: Promise.resolve(evidence), say: () => false, stop: () => Promise.resolve(evidence) };
  };

  const settings = ["settings.json", "settings.local.json"].filter((n) => existsSync(path.join(request.folder, ".claude", n)));
  if (settings.length > 0) return refused(`Remove before the turn starts: ${settings.map((n) => `.claude/${n}`).join(", ")}`);
  if (!request.model) return refused("No model given");

  let cli = options.cli;
  if (!cli) {
    const program = claudeDriver.program({ resolveCli: () => chooseCli({ env: process.env, host: "127.0.0.1" }) } as ChatDeps);
    cli = program.cli;
  }
  const argv = [
    ...cli.prefix,
    ...claudeDriver.launchArgs({
      task: { sessionUuid: expected, cwd: request.folder, title: "Unattended turn", pluginDirs: [] },
      sessionExists,
      // dontAsk is not one of the chat's modes; the managed assistant turn passes it the same way.
      mode: "dontAsk" as ChatMode,
      model: request.model,
    }),
    ...STRICT_FLAGS,
    "--tools", request.permissions.tools,
    "--allowedTools", ...request.permissions.allowed,
    "--disallowedTools", ...request.permissions.denied,
  ];

  const session = new ChatSession(`turn-${expected}`, Date.now, claudeDriver);
  session.boundSessionId = expected;

  let child: ChatChild | null = null;
  let stdoutClosed: Promise<void> = Promise.resolve();
  const spawnFn: ChatSpawnFn = (file, args, opts) => {
    child = (options.spawn ?? realSpawn)(file, args, opts);
    stdoutClosed = new Promise((resolve) => child?.stdout.once("close", () => resolve()).once("end", () => resolve()));
    child.stdout.on("data", (chunk: Buffer | string) => { const s = String(chunk); if (s) lastByte = s.slice(-1); });
    return child;
  };

  let proc: ChatProcess;
  let exitCode: number | null = null;
  let exitTimer: NodeJS.Timeout | undefined;
  let settle: () => void = () => undefined;
  const exited = new Promise<void>((resolve) => { settle = resolve; });

  const fail = (why: string): void => {
    failure ??= why;
    finished = true;
    proc.kill();
  };

  const onLine = (line: string): void => {
    options.onRawLine?.(line);
    if (cut) return;
    let item: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) item = parsed as Record<string, unknown>;
    } catch { /* damaged */ }
    if (!item) return fail("damaged line");
    const other = item.session_id;
    if (typeof other === "string" && other !== "" && other !== expected) return fail("foreign session id");
    if (item.type === "system" && item.subtype === "init") {
      if (++starts > 1) return fail("second start");
      if (other !== expected) return fail("start without the session id");
      if (item.permissionMode !== "dontAsk") return fail(`client runs in mode ${String(item.permissionMode)}`);
      sessionId = expected;
      announce(expected);
    }
    if (item.type === "result") {
      results.push(item);
      if (results.length > 1) return fail("second result");
    }

    if (item.type === "command_lifecycle" && item.state === "started") waiting.delete(String(item.command_uuid));
    if (item.type === "user") waiting.delete(String(item.uuid));

    const signal = session.feed(session.read(line));
    if (signal) return fail(signal.detail);

    // Nothing waits for a person: whatever reached the session as a pending request is declined here and now.
    // A decided item refuses any later answer (chat-requests.ts pendingOf).
    for (const i of session.items.slice()) {
      if (i.kind === "permission" && i.state === "pending") {
        declined.push(i.toolName);
        proc.write(session.decidePermission(i.id, "deny", DECLINE));
      } else if ((i.kind === "question" || i.kind === "plan") && i.state === "pending") {
        return fail(`the client asked for a person (${i.kind})`);
      }
    }

    if (item.type === "result" && !finished) {
      // The turn is over: no further message, EOF, and a bounded wait for the client to leave.
      finished = true;
      if (waiting.size > 0) {
        // Too late for this turn: left alone, the client starts a second turn for it (measured). End it now.
        cut = true;
        proc.kill();
        return;
      }
      proc.endStdin();
      exitTimer = setTimeout(() => { failure ??= "the client did not exit after its result"; proc.kill(); }, 15_000);
    }
  };

  try {
    proc = new ChatProcess(spawnFn, cli.file, argv, { cwd: request.folder, env: turnEnv(options.env ?? process.env) }, {
      onLine,
      onOversize: (bytes) => fail(`line over ${CHAT_LIMITS.stdoutLineBytes} bytes (${bytes})`),
      onExit: (info) => { exitCode = info.code; settle(); },
      onFault: (err) => fail(`pipe broke: ${err.message.slice(0, 120)}`),
    });
  } catch (err) {
    return refused(`spawn failed: ${String((err as Error).message).slice(0, 200)}`);
  }
  options.onSpawn?.({ pid: proc.pid, argv });

  const deadline = setTimeout(() => fail("deadline passed"), request.deadlineMs);
  proc.write(session.addUserMessage(request.prompt));

  const done = (async (): Promise<TurnEvidence> => {
    await exited;
    finished = true;
    clearTimeout(deadline);
    clearTimeout(exitTimer);
    // 'exit' can come before the last output is read.
    await Promise.race([stdoutClosed, new Promise((r) => setTimeout(r, 500))]);
    const undelivered = [...waiting.values()];
    session.end(failure ? "stopped" : "closed");
    const result = results.length === 1 ? results[0] : null;
    const why = failure
      ?? (!cut && lastByte !== "\n" ? "damaged line (cut at the end)" : null)
      ?? (!cut && exitCode !== 0 ? `client exited with ${String(exitCode)}` : null)
      ?? (starts !== 1 ? "session did not start" : null)
      ?? (!result ? "no result" : null)
      ?? (result && (result.subtype !== "success" || result.is_error !== false) ? `result ${String(result.subtype)}` : null);
    if (!sessionId) refuseStart(new Error(why ?? "session did not start"));
    return {
      ok: why === null,
      subtype: result && typeof result.subtype === "string" ? result.subtype : null,
      sessionId,
      usage: result ? usageOf(result.usage) : null,
      failure: why,
      undelivered,
      declined,
    };
  })();

  return {
    started,
    done,
    say(text) {
      if (finished || proc.hasExited) return false;
      const line = session.addUserMessage(text);
      waiting.set((JSON.parse(line) as { uuid: string }).uuid, text);
      proc.write(line);
      return true;
    },
    stop() {
      if (!proc.hasExited) fail("stopped by the caller");
      return done;
    },
  };
}
