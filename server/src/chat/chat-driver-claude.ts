/*
 * chat-driver-claude.ts — Claude Code behind the chat's driver seam (FR-01.86, chat-driver.ts): the stream-json
 * child (chat-argv.ts, chat-protocol.ts, chat-reducer.ts), the version check and the session file.
 */
import { buildChatArgv } from "./chat-argv.js";
import { verdictOf } from "./chat-cli.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatDriver, ChatProgram } from "./chat-driver.js";
import { olderClaudePage } from "./chat-history-older.js";
import { HistorySeeder } from "./chat-history-retry.js";
import {
  encodeAllow, encodeCancelAsyncMessage, encodeDeny, encodeInitialize, encodeInterrupt, encodeMcpStatus,
  encodeSetModel, encodeSetPermissionMode, encodeUserMessage, parseCliLine, type CliEvent,
} from "./chat-protocol.js";
import { CliEventReducer } from "./chat-reducer.js";
import { CHAT_MODES, ChatRefusal } from "./chat-types.js";

const KEEP_PLANNING = "The user wants to keep planning. Do not start implementing yet.";

function claudeProgram(deps: ChatDeps): ChatProgram {
  const cli = deps.resolveCli();
  if (!cli.ok) throw new ChatRefusal("cli_not_found", cli.reason);
  const verdict = verdictOf(cli);
  if (verdict.kind === "unsupported") throw new ChatRefusal("chat_cli_unsupported", verdict.reason);
  return { cli, unverified: verdict.kind === "unverified" ? verdict.raw : null };
}

export const claudeDriver: ChatDriver = {
  client: "claude",
  capabilities: { modes: CHAT_MODES, planApproval: true, takeBack: true, slashCommands: true, toolAccess: true, remoteControl: true },

  program: claudeProgram,
  findConversation: (deps, task) => deps.findSession(task.sessionUuid),
  launchArgs: buildChatArgv,
  // The command list is only a convenience: a dead child shows on the first message (E-1).
  open(session, write) {
    try { write(session.requestCommands()); } catch { session.cancelCommands(); }
  },
  reader(session) {
    const reducer = new CliEventReducer(session);
    return Object.assign(reducer, { read: parseCliLine, apply: (event: unknown) => reducer.handle(event as CliEvent) });
  },
  history: (i) => new HistorySeeder(i.deps, i.session, i.sessionId, i.spawned, i.tail, i.lastOwn, undefined, i.ownPid, i.hasChild),
  olderPage: olderClaudePage,

  send: (text, m) => encodeUserMessage(text, m.messageId, m.sessionId),
  interrupt: encodeInterrupt,
  approve: (requestId, reply) => (reply.allow ? encodeAllow(requestId, reply.input, reply.remember) : encodeDeny(requestId, reply.message)),
  answer: (requestId, questions, answers) => encodeAllow(requestId, { questions, answers }),
  setMode: encodeSetPermissionMode,
  setModel: encodeSetModel,
  plan: (requestId, approve, input) => (approve ? encodeAllow(requestId, input) : encodeDeny(requestId, KEEP_PLANNING)),
  cancelMessage: encodeCancelAsyncMessage,
  listCommands: encodeInitialize,
  toolStatus: encodeMcpStatus,
};
