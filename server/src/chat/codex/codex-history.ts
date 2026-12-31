/*
 * codex-history.ts — the earlier conversation of a stored thread (FR-01.86): a short-lived app-server reads it
 * (`thread/read`, no model call) and ends. While the server holds a chat, its own items are the conversation.
 */
import type { ChatHistory, ChatHistoryInput } from "../chat-driver.js";
import { ChatProcess, type ChatSpawnFn } from "../chat-process.js";
import type { ChatItem } from "../chat-types.js";
import type { CodexExe } from "./codex-cli.js";
import { chatItemsOf } from "./codex-items.js";
import { initializeLines, isObject, parseRpcLine, rpcRequest, text, type Json } from "./codex-rpc.js";

export const HISTORY_LIMIT_MS = 15_000;

export interface CodexHistoryPorts {
  spawn: ChatSpawnFn;
  env(): NodeJS.ProcessEnv;
  exe(): CodexExe | null;
}

/** The items of a `thread/read` answer, oldest first. */
export function threadItems(result: Json): ChatItem[] | null {
  const thread = isObject(result.thread) ? result.thread : null;
  if (!thread || !Array.isArray(thread.turns)) return null;
  return thread.turns.filter(isObject).flatMap((turn) => {
    const ts = typeof turn.startedAt === "number" ? turn.startedAt * 1000 : 0;
    return (Array.isArray(turn.items) ? turn.items : []).filter(isObject).flatMap((i) => chatItemsOf(i, ts));
  });
}

export function codexHistory(ports: CodexHistoryPorts, input: ChatHistoryInput, limitMs = HISTORY_LIMIT_MS): ChatHistory {
  let done: Promise<void> = Promise.resolve();
  let proc: ChatProcess | null = null;
  let stopped = false;
  const seed = (items: ChatItem[]): void => {
    if (!stopped) input.session.seed([...items, ...input.tail()]);
  };
  const read = (threadId: string): Promise<void> => new Promise<void>((resolve) => {
    let finished = false;
    const finish = (items: ChatItem[] | null): void => {
      if (finished) return; // a kill, an exit and the time limit can all follow the answer
      finished = true;
      clearTimeout(timer);
      proc?.kill();
      proc = null;
      seed(items ?? [{ kind: "notice", id: "codex-history", text: "The earlier conversation could not be read from Codex.", level: "warn" }]);
      resolve();
    };
    const timer = setTimeout(() => finish(null), limitMs);
    timer.unref?.();
    const exe = ports.exe();
    if (!exe) return finish(null);
    try {
      proc = new ChatProcess(ports.spawn, exe.file, [...exe.prefix, "app-server"], { cwd: input.deps.getTask?.(input.session.taskId)?.cwd ?? process.cwd(), env: ports.env() }, {
        onLine: (line) => {
          const m = parseRpcLine(line);
          if (m.kind !== "response") return;
          if (m.error) return finish(null);
          if (m.id === "history") finish(threadItems(m.result ?? {}));
        },
        onOversize: () => finish(null),
        onExit: () => finish(null),
        onFault: () => finish(null),
      });
      const [initialize, initialized] = initializeLines("init");
      proc.write(initialize);
      proc.write(initialized);
      proc.write(rpcRequest("history", "thread/read", { threadId, includeTurns: true }));
    } catch {
      finish(null);
    }
  });
  const id = text(input.sessionId);
  return {
    start() {
      if (input.tail().length > 0) seed([]);
      if (id) done = read(id);
    },
    fresh: () => done,
    get pending() { return done; },
    stop() {
      stopped = true;
      proc?.kill();
    },
  };
}
