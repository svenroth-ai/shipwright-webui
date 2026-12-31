/*
 * chat-manager-managed.ts — one frame for an assistant conversation (managed-chat-turn.ts): a turn per message,
 * with its receipt settled before the chat rests again (FR-01.86).
 */
import { assertNotClear } from "./chat-clear-check.js";
import { retireChangedProcess, spawnManagedTurn } from "./managed-chat-turn.js";
import type { ConversationResult } from "./assistant-conversation.js";
import type { ChatDeps } from "./chat-deps.js";
import type { Entry } from "./chat-manager-entry.js";
import { requireRoom } from "./chat-room.js";
import { ChatRefusal, type ChatClientFrame } from "./chat-types.js";

/** What the manager lends a managed turn. */
export interface ManagedHost {
  deps: ChatDeps;
  entries(): IterableIterator<Entry>;
  kill(e: Entry): void;
  discard(e: Entry): void;
  ensureReaper(): void;
}

export async function handleManagedFrame(host: ManagedHost, e: Entry, frame: ChatClientFrame): Promise<ChatRefusal | null> {
  const runtime = host.deps.assistantConversations;
  if (!runtime?.has(e.taskId)) return new ChatRefusal("session_ended", "Reconnect to the saved conversation.");
  if (frame.type === "stop" || frame.type === "end") {
    e.cancelled = true;
    if (e.proc && !e.proc.hasExited) host.kill(e);
    return null;
  }
  if (frame.type !== "send" || !frame.clientId || frame.creator) return new ChatRefusal("invalid_frame", "This assistant conversation accepts only messages, tool decisions and Stop.");
  const text=frame.text.trim() || (frame.images?.length ? "[Image]" : "");
  if (e.session.hasAccepted(frame.clientId)) return runtime.matches(e.taskId,frame.clientId,text,frame.images) ? null : new ChatRefusal("invalid_frame","This message ID was already used for different text.");
  if (e.managedSettling || e.starting || e.proc && !e.proc.hasExited && !e.managedWarm?.available) return new ChatRefusal("turn_running", "Wait for the current turn to finish.");
  try { assertNotClear(frame.text,e.session.cmds.clearNames); requireRoom(host.entries(), e.taskId, host.deps.maxProcesses); } catch (error) { return error instanceof ChatRefusal ? error : new ChatRefusal("too_many_chats"); }
  e.cancelled = false;
  e.kills = 0;
  e.killNoticed = false;
  e.lastActivity = host.deps.now();
  if (e.session.isEnded) e.session.revive("starting"); else e.session.setStatus("starting");
  const launch = async () => {
    const policy = await runtime.begin(e.taskId,frame.clientId!,text,e.managedWarm?.available ? e.proc?.pid : undefined,frame.assistantOptions,frame.images);
    if (!policy) { const history=runtime.history(e.taskId); e.session.replaceTranscript(history.items,history.older); e.session.setStatus("idle"); return; }
    try {
      const options=frame.assistantOptions;
      if (frame.images?.length && !policy.native || policy.mode!==options?.mode || (options && policy.model!==options.model))
        throw new ChatRefusal("session_ended","The selected model or mode could not be verified.");
      await retireChangedProcess(e,policy);
      if(e.managedWarm?.available && e.proc && !e.proc.hasExited) {
        e.managedWarm.send(policy,text,frame.clientId!);
      } else {
        spawnManagedTurn({deps:host.deps,runtime,settled:(entry,result,warning) => settleManaged(host,entry,result,warning)},e,policy,text,frame.clientId!);
      }
      host.ensureReaper();
    } catch (error) {
      settleManaged(host,e,{status:"interrupted",reply:"",costUsd:null});
      throw error;
    }
  };
  e.starting = launch();
  try { await e.starting; return null; }
  catch (error) {
    if (!e.managedSettling && !e.session.isEnded) e.session.setStatus("idle");
    return error instanceof ChatRefusal ? error : new ChatRefusal("session_ended", "Could not verify the conversation turn. Check the saved chat before retrying.");
  } finally { e.starting = null; }
}

function settleManaged(host: ManagedHost, e: Entry, result: ConversationResult, warning?:string): void {
  if (e.managedSettling) return;
  const runtime = host.deps.assistantConversations!;
  e.managedSettling = runtime.settle(e.taskId,result).then(saved => {
    if (saved) { const history=runtime.history(e.taskId); e.session.replaceTranscript(history.items,history.older); }
    if (warning) e.session.add({kind:"notice",id:`choice-${Date.now()}`,text:warning,level:"warn"});
    if (!saved) { if(e.managedWarm && e.proc && !e.proc.hasExited) host.kill(e); e.session.add({kind:"notice",id:`settlement-${Date.now()}`,text:"The turn ended but its receipt could not be verified. Check the saved conversation before continuing.",level:"warn"}); }
    if (e.session.isEnded) e.session.revive("idle"); else e.session.setStatus("idle");
  }).catch(() => {
    if(e.managedWarm && e.proc && !e.proc.hasExited) host.kill(e);
    e.session.add({kind:"notice",id:`settlement-${Date.now()}`,text:"The turn receipt could not be verified. Check the saved conversation before continuing.",level:"warn"});
    if (!e.session.isEnded) e.session.setStatus("idle");
  }).finally(() => {
    e.managedSettling = undefined;
    if ((e.discardOnExit || e.session.listenerCount === 0) && (!e.proc || e.proc.hasExited)) host.discard(e);
  });
}
