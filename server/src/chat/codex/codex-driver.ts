/*
 * codex-driver.ts — the native `codex app-server` behind the chat's driver seam (FR-01.86, chat-driver.ts).
 * One driver per chat: it holds that chat's thread and turn ids (chat-drivers.ts).
 */
import type { ChatDriver, ChatLaunchInput, ChatOpened } from "../chat-driver.js";
import { ChatRefusal } from "../chat-types.js";
import { codexProgram, probeCodexVersion, resolveCodex, type CodexExe } from "./codex-cli.js";
import { codexHistory, type CodexHistoryPorts } from "./codex-history.js";
import { CodexReader } from "./codex-reader.js";
import { APPROVAL_DEFAULTS, initializeLines, isObject, rpcRequest, text, THREAD_SANDBOX, TURN_SANDBOX, type Json } from "./codex-rpc.js";
import { CodexState } from "./codex-state.js";

export interface CodexPorts extends Omit<CodexHistoryPorts, "exe"> {
  exe?(): CodexExe | null;
  version?(exe: CodexExe): string;
}

export function codexDriver(ports: CodexPorts): ChatDriver {
  const state = new CodexState();
  const exe = ports.exe ?? (() => resolveCodex(ports.env()));
  const ask = (method: string, params: Json): Promise<Json> => new Promise((resolve, reject) => {
    const id = state.id("thread");
    state.waiting.set(id, { resolve, reject: (e) => reject(refusalOf(e.message)) });
    state.write(rpcRequest(id, method, params));
  });

  const open = async (input: ChatLaunchInput): Promise<ChatOpened> => {
    const [initialize, initialized] = initializeLines("init");
    const ready = new Promise<Json>((resolve, reject) => state.waiting.set("init", { resolve, reject: (e) => reject(refusalOf(e.message)) }));
    state.write(initialize);
    await ready;
    state.write(initialized);
    const settings = { cwd: input.task.cwd, ...APPROVAL_DEFAULTS, sandbox: THREAD_SANDBOX }; // no model: Codex keeps its own
    // A stored thread is resumed, so the same id comes back.
    // Without the earlier turns, so that a long thread answers in one line that fits.
    const result = input.task.threadId ? await ask("thread/resume", { threadId: input.task.threadId, ...settings, excludeTurns: true }) : await ask("thread/start", settings);
    const threadId = isObject(result.thread) ? text(result.thread.id) : null;
    if (threadId === null) throw new ChatRefusal("chat_cli_unsupported", "The Codex app-server answered without a thread id.");
    return { conversationId: threadId };
  };

  return {
    client: "codex",
    capabilities: { modes: ["default"], planApproval: false, takeBack: false, slashCommands: false, toolAccess: false, remoteControl: false },

    facts: () => ({ model: state.model, tokens: state.contextTokens, compactedSince: state.compacted }),

    program: () => codexProgram(exe(), ports.version ?? ((e) => probeCodexVersion(e, ports.env()))),
    // A thread has no file the chat may look at: Codex refuses a second writer itself.
    findConversation: async (_deps, task) => (task.threadId ? { mtimeMs: 0, sizeBytes: 0 } : null),
    // As the terminal launch (launcher-codex.ts): 1.0 event records are stamped with the task's session id, which
    // Codex's shell tool only passes on when it inherits the whole environment.
    launchArgs: () => ["app-server", "-c", "shell_environment_policy.inherit=all"],
    launchEnv: (task) => ({ SHIPWRIGHT_SESSION_ID: task.sessionUuid }),
    open(_session, write, input) {
      state.reset();
      state.write = write;
      state.requests.folder = input!.task.cwd;
      return open(input!);
    },
    reader: (session) => new CodexReader(session, state),
    history: (input) => codexHistory({ spawn: ports.spawn, env: ports.env, exe }, input),
    olderPage: async () => ({ status: 404, error: "history_missing" }),

    send(message, m) {
      const input = [{ type: "text", text: message, text_elements: [] }];
      const threadId = state.threadId ?? m.sessionId ?? "";
      if (m.running && state.turnId) return rpcRequest(state.id("steer"), "turn/steer", { threadId, clientUserMessageId: m.messageId, input, expectedTurnId: state.turnId });
      return rpcRequest(state.id("turn"), "turn/start", { threadId, clientUserMessageId: m.messageId, input, ...APPROVAL_DEFAULTS, sandboxPolicy: TURN_SANDBOX });
    },
    interrupt: (requestId) => rpcRequest(requestId, "turn/interrupt", { threadId: state.threadId ?? "", turnId: state.turnId ?? "" }),
    approve: (requestId, reply) => state.requests.approve(requestId, reply),
    answer: (requestId, _questions, answers) => state.requests.answer(requestId, answers),
    setMode: () => null,
    setModel: () => null,
    plan: () => unsupported(),
    cancelMessage: () => unsupported(),
    listCommands: () => unsupported(),
    toolStatus: () => unsupported(),
  };
}

/** The capabilities say none of these is asked for. */
function unsupported(): never {
  throw new ChatRefusal("unknown_item", "Codex chat does not offer this");
}

/** Codex keeps one writer per thread; anything else it says during the handshake is passed on. */
function refusalOf(message: string): ChatRefusal {
  return /active writer/i.test(message)
    ? new ChatRefusal("session_maybe_live_elsewhere", "This conversation is open elsewhere. Close it there and try again.")
    : new ChatRefusal("handshake_failed", `Codex: ${message.slice(0, 200)}`);
}
