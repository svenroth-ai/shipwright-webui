/*
 * turn-runner.ts — one unattended Shipwright 2.0 author step on the chat engine (FR-01.86), as strict as the core's
 * own headless call (tools/sw_loop.py), in a session a person could later look into.
 *
 * Reused, not copied: the Claude driver (launch args, encoders, reader), ChatSession (the same message path a chat
 * uses), ChatProcess (pipes, line split, tree kill), the chat child's environment.
 *
 * The step ends when the client is idle and every input given before that moment was answered: an input that arrives
 * while the answer streams is taken up by the client in a follow-on turn of the same process (a second start and a
 * second result). An input that arrives after that is refused and so never reaches the session.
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
import type { TurnOutcome, TurnRequest, TurnUsage } from "./turn-wire.js";

export interface TurnHandle {
  /** Resolves with the session id once the client has started; rejects when it never does. */
  started: Promise<string>;
  done: Promise<TurnOutcome>;
  /** Operator input while the step works; false: not taken and never written to the client. */
  say(id: string, text: string): boolean;
  stop(): Promise<TurnOutcome>;
}

export interface TurnOptions {
  spawn?: ChatSpawnFn;
  cli?: { file: string; prefix: string[] };
  /** The server's environment; the chat child's strips and the core's are applied to it. */
  env?: NodeJS.ProcessEnv;
  /** The chat engine's session of the change (chat-manager-step.ts). */
  session?: ChatSession;
  onProcess?(proc: ChatProcess): void;
  /** The client started on the input of this id. */
  onTaken?(id: string): void;
  /** Every line the client printed, as it came (diagnostics). */
  onRawLine?(line: string): void;
  /** How long the client may take to start the follow-on turn for a late input. */
  followOnMs?: number;
}

const STRICT_FLAGS = ["--setting-sources", "project", "--strict-mcp-config"];
const DECLINE = "Unattended step: this tool call is outside the permission set and nobody will approve it.";
/** Inputs that would change the model, the mode or the conversation of a running step. */
const REFUSED_INPUT = /^\s*\/(model|permissions|allowed-tools|plan|mode|config|settings|clear|reset|new|resume|add-dir)\b/i;
const FOLLOW_ON_MS = 30_000;
const EXIT_MS = 15_000;

/** The child's environment: the chat's, without provider overrides, with what the core sets for its own turns, and nothing that runs on by itself. */
export function turnEnv(source: NodeJS.ProcessEnv, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = toSpawnEnv(buildChatEnv(source));
  for (const key of Object.keys(env)) {
    if (/^(ANTHROPIC_|CLAUDE_CODE_USE_|SHIPWRIGHT_TURN_)/i.test(key)) delete env[key];
  }
  return {
    ...env,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
    GIT_TERMINAL_PROMPT: "0",
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    CLAUDE_CODE_DISABLE_CRON: "1",
    ...extra,
  };
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const sum = (values: (number | null)[]): number | null =>
  values.length > 0 && values.every((n) => n !== null) ? (values as number[]).reduce((a, b) => a + b, 0) : null;

/** The core's counting, summed over the results: input includes both cache figures (sw_usage.py). */
function usageOf(results: Record<string, unknown>[]): TurnUsage | null {
  if (results.length === 0) return null;
  const each = results.map((r) => (typeof r.usage === "object" && r.usage !== null ? r.usage : {}) as Record<string, unknown>);
  return {
    input: sum(each.map((u) => sum([u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map(count)))),
    cachedInput: sum(each.map((u) => count(u.cache_read_input_tokens))),
    output: sum(each.map((u) => count(u.output_tokens))),
  };
}

const succeeded = (r: Record<string, unknown>): boolean => r.subtype === "success" && r.is_error === false;

export function runTurn(request: TurnRequest, options: TurnOptions = {}): TurnHandle {
  const expected = request.session ?? randomUUID();
  let sessionId: string | null = null;
  let failure: string | null = null;
  let finished = false;
  let starts = 0;
  let followOn = false;
  /** The process was ended on purpose after its last result; what it prints or exits with after that is not judged. */
  let cut = false;
  const results: Record<string, unknown>[] = [];
  const declined: string[] = [];
  /** Inputs written to the client that it has not started on: its message id -> the caller's id. */
  const waiting = new Map<string, string>();
  let lastByte = "\n";
  let announce: (id: string) => void = () => undefined;
  let refuseStart: (err: Error) => void = () => undefined;
  const started = new Promise<string>((resolve, reject) => { announce = resolve; refuseStart = reject; });
  started.catch(() => undefined);

  const refused = (why: string): TurnHandle => {
    const outcome: TurnOutcome = { ok: false, subtype: null, sessionId: null, usage: null, failure: why, notTaken: [], declined };
    refuseStart(new Error(why));
    return { started, done: Promise.resolve(outcome), say: () => false, stop: () => Promise.resolve(outcome) };
  };

  const settings = ["settings.json", "settings.local.json"].filter((n) => existsSync(path.join(request.folder, ".claude", n)));
  if (settings.length > 0) return refused(`Remove before the step starts: ${settings.map((n) => `.claude/${n}`).join(", ")}`);

  const cli = options.cli ?? claudeDriver.program({ resolveCli: () => chooseCli({ env: process.env, host: "127.0.0.1" }) } as ChatDeps).cli;
  const argv = [
    ...cli.prefix,
    ...claudeDriver.launchArgs({
      task: { sessionUuid: expected, cwd: request.folder, title: "Shipwright step", pluginDirs: [] },
      sessionExists: request.session !== null,
      // dontAsk is not one of the chat's modes; the managed assistant turn passes it the same way.
      mode: "dontAsk" as ChatMode,
      model: request.model,
    }),
    ...STRICT_FLAGS,
    "--tools", request.permissions.tools,
    "--allowedTools", ...request.permissions.allowed,
    "--disallowedTools", ...request.permissions.denied,
  ];

  const session = options.session ?? new ChatSession(`step-${expected}`, Date.now, claudeDriver);
  session.boundSessionId = expected;

  let stdoutClosed: Promise<void> = Promise.resolve();
  const spawnFn: ChatSpawnFn = (file, args, opts) => {
    const child: ChatChild = (options.spawn ?? realSpawn)(file, args, opts);
    stdoutClosed = new Promise((resolve) => child.stdout.once("close", () => resolve()).once("end", () => resolve()));
    child.stdout.on("data", (chunk: Buffer | string) => { const s = String(chunk); if (s) lastByte = s.slice(-1); });
    return child;
  };

  let proc: ChatProcess;
  let exitCode: number | null = null;
  let exitTimer: NodeJS.Timeout | undefined;
  let followTimer: NodeJS.Timeout | undefined;
  let settle: () => void = () => undefined;
  const exited = new Promise<void>((resolve) => { settle = resolve; });

  const fail = (why: string): void => {
    failure ??= why;
    finished = true;
    proc.kill();
  };
  const cutOff = (): void => {
    finished = true;
    cut = true;
    proc.kill();
  };

  /** A result: close the step, or wait for the turn the client starts for an input it has not taken yet. */
  const onResult = (result: Record<string, unknown>): void => {
    if (!succeeded(result)) return cutOff(); // the outcome is decided; a waiting input is not run
    if (waiting.size > 0) {
      followOn = true;
      followTimer = setTimeout(cutOff, options.followOnMs ?? FOLLOW_ON_MS);
      return;
    }
    finished = true;
    proc.endStdin();
    exitTimer = setTimeout(() => { failure ??= "the client did not exit after its result"; proc.kill(); }, EXIT_MS);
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
      if (starts > 0 && !followOn) return fail("second start");
      if (other !== expected) return fail("start without the session id");
      if (item.permissionMode !== "dontAsk") return fail(`client runs in mode ${String(item.permissionMode)}`);
      starts++;
      followOn = false;
      clearTimeout(followTimer);
      sessionId = expected;
      announce(expected);
    }
    if (item.type === "result") {
      if (results.length >= starts) return fail("second result");
      results.push(item);
    }
    const taken = item.type === "command_lifecycle" && item.state === "started" ? item.command_uuid : item.type === "user" ? item.uuid : undefined;
    const id = typeof taken === "string" ? waiting.get(taken) : undefined;
    if (id !== undefined) {
      waiting.delete(taken as string);
      options.onTaken?.(id);
    }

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

    if (item.type === "result" && !finished) onResult(item);
  };

  try {
    proc = new ChatProcess(spawnFn, cli.file, argv, { cwd: request.folder, env: turnEnv(options.env ?? process.env, request.env) }, {
      onLine,
      onOversize: (bytes) => fail(`line over ${CHAT_LIMITS.stdoutLineBytes} bytes (${bytes})`),
      onExit: (info) => { exitCode = info.code; settle(); },
      onFault: (err) => fail(`pipe broke: ${err.message.slice(0, 120)}`),
    });
  } catch (err) {
    return refused(`spawn failed: ${String((err as Error).message).slice(0, 200)}`);
  }
  options.onProcess?.(proc);

  const deadline = setTimeout(() => fail("deadline passed"), request.deadlineMs);
  try {
    proc.write(session.addUserMessage(request.prompt));
  } catch (err) {
    fail(`the prompt was not accepted: ${String((err as Error).message).slice(0, 120)}`);
  }

  const done = (async (): Promise<TurnOutcome> => {
    await exited;
    finished = true;
    clearTimeout(deadline);
    clearTimeout(exitTimer);
    clearTimeout(followTimer);
    // 'exit' can come before the last output is read.
    await Promise.race([stdoutClosed, new Promise((r) => setTimeout(r, 500))]);
    session.end(failure ? "stopped" : "closed");
    const bad = results.find((r) => !succeeded(r));
    const why = failure
      ?? (bad ? `result ${String(bad.subtype)}` : null)
      ?? (!cut && lastByte !== "\n" ? "damaged line (cut at the end)" : null)
      ?? (!cut && exitCode !== 0 ? `client exited with ${String(exitCode)}` : null)
      ?? (starts === 0 ? "session did not start" : null)
      ?? (results.length !== starts ? "no result" : null);
    if (!sessionId) refuseStart(new Error(why ?? "session did not start"));
    const last = results.at(-1);
    return {
      ok: why === null,
      subtype: last && typeof last.subtype === "string" ? last.subtype : null,
      sessionId,
      usage: usageOf(results),
      failure: why,
      notTaken: [...waiting.values()],
      declined,
    };
  })();

  return {
    started,
    done,
    say(id, text) {
      if (finished || proc.hasExited || !text.trim() || REFUSED_INPUT.test(text)) return false;
      try {
        const line = session.addUserMessage(text);
        waiting.set((JSON.parse(line) as { uuid: string }).uuid, id);
        proc.write(line);
      } catch {
        return false;
      }
      return true;
    },
    stop() {
      if (!proc.hasExited) fail("stopped by the caller");
      return done;
    },
  };
}
