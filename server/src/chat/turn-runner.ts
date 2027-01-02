/*
 * turn-runner.ts — one unattended Shipwright 2.0 author step on the chat engine (FR-01.86), as strict as the core's
 * own headless call (tools/sw_loop.py), in a session a person could later look into.
 *
 * Reused, not copied: the Claude driver (launch args, encoders, reader), ChatSession (the same message path a chat
 * uses), ChatProcess (pipes, line split, tree kill), the chat child's environment.
 *
 * Nothing in it is a command: project commands and skills are off, and a text that starts like one is given a first
 * line of its own, because a command's `allowed-tools` would widen the permission set without any request.
 *
 * The step ends when the client is idle and every input given before that moment was answered: an input that arrives
 * while the answer streams is taken up by the client in a follow-on turn of the same process (a second start and a
 * second result). An input that arrives after that is refused and so never reaches the session.
 */
import { randomUUID } from "node:crypto";
import { claudeDriver } from "./chat-driver-claude.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatProcess, realSpawn, type ChatChild, type ChatSpawnFn } from "./chat-process.js";
import { ChatSession } from "./chat-session.js";
import { clientCommand } from "./turn-client.js";
import { modelWatch, type ModelCapabilities } from "./turn-model-watch.js";
import { killRetryMsWithin, processEnder } from "./turn-process.js";
import { outputs, plainText, stepDeadlineMs, turnEnv, usageOf } from "./turn-rules.js";
import type { TurnOutcome, TurnOutput, TurnRequest } from "./turn-wire.js";

export interface TurnHandle {
  /** Resolves with the session id once the client has started; rejects when it never does. */
  started: Promise<string>;
  done: Promise<TurnOutcome>;
  /** Operator input while the step works; false: not taken and never written to the client. */
  say(id: string, text: string): boolean;
  stop(reason?: string): Promise<TurnOutcome>;
  /** Ends a step that still works; false: it already has its result or has ended, and nothing was done. */
  interrupt(reason: string): boolean;
}

export interface TurnOptions {
  spawn?: ChatSpawnFn;
  cli?: { file: string; prefix: string[] };
  /** The server's environment; the chat child's strips and the core's are applied to it. */
  env?: NodeJS.ProcessEnv;
  addDirs?: string[]; // outside the working copy, readable by the step (the chat's pictures)
  /** What the core that reads the step's lines takes of the models that ran; absent: nothing. */
  modelCapabilities?: Promise<ModelCapabilities | null>;
  /** What is known of it before that answer; absent or null: nothing, and the step waits for it. */
  knownModelCapabilities?: ModelCapabilities | null;
  /** A further model has run: every model so far; `line`: the core takes it at once (turn-model-watch.ts). */
  onModels?(models: string[], line: boolean): void;
  /** The chat engine's session of the change (chat-manager-step.ts). */
  session?: ChatSession;
  onProcess?(proc: ChatProcess): void;
  /** The client started the step; called before anything it prints afterwards is reported. */
  onStarted?(sessionId: string, model?: unknown): void;
  /** A text the author wrote, or a tool it used by name: never an input, a result or the environment. */
  onOutput?(output: TurnOutput): void;
  /** The client started on the input of this id. */
  onTaken?(id: string): void;
  /** Every line the client printed, as it came (diagnostics). */
  onRawLine?(line: string): void;
  /** How long the client may take to start the follow-on turn for a late input. */
  followOnMs?: number;
  killRetryMs?: number;
}

const DECLINE = "Unattended step: this tool call is outside the permission set and nobody will approve it.";
const FOLLOW_ON_MS = 30_000;
const EXIT_MS = 15_000;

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
  /** Inputs the client started on that no result has followed yet. */
  let unanswered = 0;
  let mayStillRun = false;
  const otherModel = modelWatch(options.modelCapabilities ? options.knownModelCapabilities ?? null : undefined, options.onModels);
  // A read that failed answers nothing: what the core takes stays as unknown, or as known, as it was.
  void options.modelCapabilities?.then((core) => { if (core) otherModel.answer(core); }, () => undefined);
  const results: Record<string, unknown>[] = [];
  const declined: string[] = [];
  /** Inputs taken before the step had started; reported after it. */
  const early: string[] = [];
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
    return { started, done: Promise.resolve(outcome), say: () => false, stop: () => Promise.resolve(outcome), interrupt: () => false };
  };

  const client = clientCommand(request, options, expected);
  if ("refusal" in client) return refused(client.refusal);
  const { command } = client;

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

  const ender = processEnder(() => proc, options.killRetryMs ?? killRetryMsWithin(request.deadlineMs - stepDeadlineMs(request.deadlineMs)));
  const fail = (why: string): void => {
    failure ??= why;
    finished = true;
    ender.end();
  };
  const cutOff = (): void => {
    finished = true;
    cut = true;
    ender.end();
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
    exitTimer = setTimeout(() => fail("the client did not exit after its result"), EXIT_MS);
  };

  const onLine = (line: string): void => {
    options.onRawLine?.(line);
    let item: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) item = parsed as Record<string, unknown>;
    } catch { /* damaged */ }
    // Every line, also of a step already failed or cut off: the core has to learn what ran.
    const model = item ? otherModel(item) : null;
    if (cut || failure) return; // a failed step is not judged further and reports nothing more as taken
    if (!item) return fail("damaged line");
    const other = item.session_id;
    if (typeof other === "string" && other !== "" && other !== expected) return fail("foreign session id");
    if (item.permissionMode !== undefined && item.permissionMode !== "dontAsk") return fail(`client runs in mode ${String(item.permissionMode)}`);
    if (item.type === "system" && item.subtype === "init") {
      if (starts > 0 && !followOn) return fail("second start");
      if (other !== expected) return fail("start without the session id");
      if (item.permissionMode !== "dontAsk") return fail("the client names no permission mode");
      starts++;
      followOn = false;
      clearTimeout(followTimer);
      sessionId = expected;
      announce(expected);
      if (starts === 1) {
        options.onStarted?.(expected, item.model);
        for (const key of early.splice(0)) options.onTaken?.(key);
      }
    }
    if (item.type === "result") {
      if (results.length >= starts) return fail("second result");
      results.push(item);
      unanswered = 0;
    }
    const taken = item.type === "command_lifecycle" && item.state === "started" ? item.command_uuid : item.type === "user" ? item.uuid : undefined;
    const id = typeof taken === "string" ? waiting.get(taken) : undefined;
    if (id !== undefined) {
      waiting.delete(taken as string);
      unanswered++;
      if (starts > 0) options.onTaken?.(id);
      else early.push(id);
    }

    const signal = session.feed(session.read(line));
    if (signal) return fail(signal.detail);
    if (model) return fail(model);
    if (starts > 0) for (const output of outputs(item)) options.onOutput?.(output);

    // Nothing waits for a person: whatever reached the session as a pending request is declined here and now.
    // A decided item refuses any later answer (chat-requests.ts pendingOf).
    for (const i of session.items.slice()) {
      if (i.kind === "permission" && i.state === "pending") {
        declined.push(i.toolName);
        const reply = session.decidePermission(i.id, "deny", DECLINE);
        // After the end of its input the client cannot be answered; it cannot be approved either.
        try { proc.write(reply); } catch { /* gone or closed */ }
      } else if ((i.kind === "question" || i.kind === "plan") && i.state === "pending") {
        return fail(`the client asked for a person (${i.kind})`);
      }
    }

    if (item.type === "result" && !finished) onResult(item);
  };

  try {
    proc = new ChatProcess(spawnFn, command.file, command.args, { cwd: request.folder, env: turnEnv(options.env ?? process.env, request.env), guarded: true }, {
      onLine,
      onOversize: (bytes) => fail(`line over ${CHAT_LIMITS.stdoutLineBytes} bytes (${bytes})`),
      onExit: (info) => { exitCode = info.code; settle(); },
      onFault: (err) => fail(`pipe broke: ${err.message.slice(0, 120)}`),
    });
  } catch (err) {
    return refused(`spawn failed: ${String((err as Error).message).slice(0, 200)}`);
  }
  options.onProcess?.(proc);

  const deadline = setTimeout(() => fail("deadline passed"), stepDeadlineMs(request.deadlineMs));
  try {
    proc.write(session.addUserMessage(plainText(request.prompt)));
  } catch (err) {
    fail(`the prompt was not accepted: ${String((err as Error).message).slice(0, 120)}`);
  }

  const done = (async (): Promise<TurnOutcome> => {
    const stuck = (await Promise.race([exited, ender.gaveUp])) === "gave_up" && !proc.hasExited;
    if (!stuck) ender.clear();
    mayStillRun = stuck || proc.unconfirmed;
    finished = true;
    clearTimeout(deadline);
    clearTimeout(exitTimer);
    clearTimeout(followTimer);
    // 'exit' can come before the last output is read.
    await Promise.race([stdoutClosed, new Promise((r) => setTimeout(r, 500))]);
    session.end(failure ? "stopped" : "closed");
    const bad = results.find((r) => !succeeded(r));
    const usage = usageOf(results);
    const models = otherModel.models();
    const why = (mayStillRun ? `${failure ?? "the client did not end"}; its process may still be running (pid ${String(proc.pid)})` : null)
      ?? failure
      ?? (bad ? `result ${String(bad.subtype)}` : null)
      ?? (!cut && lastByte !== "\n" ? "damaged line (cut at the end)" : null)
      ?? (!cut && exitCode !== 0 ? `client exited with ${String(exitCode)}` : null)
      ?? (starts === 0 ? "session did not start" : null)
      ?? (results.length !== starts ? "no result" : null)
      ?? (unanswered > 0 ? "an input was taken and never answered" : null)
      ?? (!usage || Object.values(usage).includes(null) ? "the client reported no usage" : null);
    if (!sessionId) refuseStart(new Error(why ?? "session did not start"));
    const last = results.at(-1);
    return {
      ok: why === null,
      subtype: last && typeof last.subtype === "string" ? last.subtype : null,
      sessionId,
      usage,
      ...(mayStillRun ? { mayStillRun } : {}),
      ...(models ? { models } : {}),
      failure: why,
      notTaken: [...waiting.values()],
      declined,
    };
  })();

  return {
    started,
    done,
    say(id, text) {
      if (finished || proc.hasExited || !text.trim()) return false;
      try {
        const line = session.addUserMessage(plainText(text));
        waiting.set((JSON.parse(line) as { uuid: string }).uuid, id);
        proc.write(line);
      } catch {
        return false;
      }
      return true;
    },
    stop(reason = "stopped by the caller") {
      if (!proc.hasExited) fail(reason);
      return done;
    },
    interrupt(reason) {
      if (finished || proc.hasExited) return false;
      fail(reason);
      return true;
    },
  };
}
