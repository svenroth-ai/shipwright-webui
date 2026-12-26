import type { CreatorLibrarySelection, CreatorSummary, CreatorPendingAction } from "../core/creator-conversation-contract.js";
import { randomUUID } from "node:crypto";
import { ChatSession } from "../chat/chat-session.js";
import { parseCliLine } from "../chat/chat-protocol.js";
import { ChatRefusal, type ChatClientFrame, type ChatItem } from "../chat/chat-types.js";
import type { ChatManager } from "../chat/chat-manager.js";

type CreatorSource = { assistantId: string; learnings: { line: number; hash: string }[] };
export type CreatorSelection = { base?: string; source?: CreatorSource };
export function sameSelection(left: CreatorSelection, right: CreatorSelection): boolean {
  return left.base === right.base && left.source?.assistantId === right.source?.assistantId && (left.source?.learnings.length ?? 0) === (right.source?.learnings.length ?? 0) && (left.source?.learnings ?? []).every(ref => right.source?.learnings.some(row => row.line === ref.line && row.hash === ref.hash));
}
export type CreatorState = CreatorSelection & {
  revision: number;
  running?: boolean;
  messages: { role: "user" | "assistant"; text: string }[];
  folder?: string;
  candidate?: string;
  outcome?: string;
  restartRequired?: boolean;
  summary?: CreatorSummary; pendingAction?: CreatorPendingAction; librarySkill?: CreatorLibrarySelection;
};
export type CreatorTurn = CreatorSelection & { action: "nativeTurn"; mode: "chat" | "build"; revision: number; message: string; researchTopic?: string; reference?: string; restart?: true; librarySkill?: CreatorLibrarySelection };
export class CreatorTurnBlocked extends Error {
  constructor(code: string | undefined) {
    const messages: Record<string, string> = {
      denied: "Leadwright refused this turn. Check access or the assistant budget before retrying.",
      conflict: "The conversation or its sources changed. Check the saved draft before sending again.",
      validation: "Check the input and selected learning or skill references, then check the saved draft.",
      busy: "Another request is still running. Check the saved draft before retrying.",
      failed: "Leadwright could not verify the result. Check the saved draft before trying again.",
    };
    super(code && Object.hasOwn(messages, code) ? messages[code] : "Could not confirm the request. Check the saved draft before sending again.");
  }
}
export interface CreatorChatPorts {
  turn(request: CreatorTurn, onLine: (line: string) => void, signal: AbortSignal): Promise<CreatorState | null>;
  cancel(revision: number): Promise<boolean>;
  canStart(): boolean;
  close?(): void;
}

interface Entry {
  id: string;
  selection: CreatorSelection;
  draft: CreatorState;
  session: ChatSession;
  running: boolean;
  uncertain: boolean;
  seen: Set<string>;
  cancelRequested: boolean;
  controller?: AbortController;
  closeSockets: Set<() => void>;
}

function messages(draft: CreatorState, existing: ChatItem[] = []): ChatItem[] {
  const userItems = existing.filter(item => item.kind === "user");
  let user = 0;
  return draft.messages.map((message, index): ChatItem => {
    if (message.role === "assistant") return { kind: "assistant_text", id: `creator-a-${index}`, text: message.text, done: true };
    const prior = userItems[user++];
    return { kind: "user", id: prior?.id ?? `creator-u-${index}`, text: message.text, ts: prior?.ts ?? Date.now(), ...(prior?.clientId ? { clientId: prior.clientId } : {}) };
  });
}

/** One operator-owned draft, one active paid turn, and the same reducer/socket as task chat. */
export class CreatorChatManager implements Pick<ChatManager, "attachWhenReady" | "handle"> {
  private entry?: Entry;
  constructor(private readonly ports: CreatorChatPorts) {}
  get running(): boolean { return this.entry?.running === true; }
  get draft(): CreatorState | undefined { return this.entry ? { ...this.entry.draft, ...this.entry.selection, running: this.entry.running } : undefined; }
  has(id: string): boolean { return this.entry?.id === id; }
  open(draft: CreatorState, selection: CreatorSelection): string | null {
    const current = this.entry;
    if (current && !current.uncertain && current.draft.revision === draft.revision && sameSelection(current.selection, selection)) return current.id;
    if (this.running) return null;
    this.invalidate();
    const id = `creator-${randomUUID()}`;
    const session = new ChatSession(id);
    session.setCreatorState(draft.revision);
    session.seed(messages(draft));
    this.entry = { id, draft, selection, session, running: false, uncertain: false, seen: new Set(), cancelRequested: false, closeSockets: new Set() };
    return id;
  }
  invalidate(): void {
    if (this.running) return;
    const entry = this.entry;
    this.entry = undefined;
    this.ports.close?.();
    for (const close of entry?.closeSockets ?? []) close();
  }
  async attachWhenReady(id: string, listener: Parameters<ChatSession["subscribe"]>[0], onDiscard?: () => void): Promise<(() => void) & { session: ChatSession }> {
    const entry = this.entry;
    if (!entry || entry.id !== id) throw new ChatRefusal("task_not_found");
    if (onDiscard) entry.closeSockets.add(onDiscard);
    const unsubscribe = entry.session.subscribe(listener);
    return Object.assign(() => { unsubscribe(); if (onDiscard) entry.closeSockets.delete(onDiscard); }, { session: entry.session });
  }
  confirmResearch(id: string, revision: number, candidate: string): boolean {
    const e = this.entry;
    if (!e || e.id !== id || e.running || !this.ports.canStart() || e.uncertain || e.draft.revision !== revision || e.draft.restartRequired ||
        e.draft.pendingAction?.kind !== "research" || e.draft.pendingAction.revision !== revision || e.draft.pendingAction.topic !== candidate) return false;
    this.begin(e, "Search this public topic", undefined, candidate);
    return true;
  }
  confirmBuild(id: string, revision: number): boolean {
    const e = this.entry;
    if (!e || e.id !== id || e.running || !this.ports.canStart() || e.uncertain || e.draft.revision !== revision || e.draft.restartRequired ||
        e.draft.folder || !e.draft.messages.length || e.draft.messages.length >= 512 || e.draft.pendingAction?.kind === "research") return false;
    this.begin(e, "Build and check the skill draft", undefined, undefined, undefined, "build");
    return true;
  }
  async handle(id: string, frame: ChatClientFrame, bound: ChatSession): Promise<ChatRefusal | null> {
    const e = this.entry;
    if (!e || e.id !== id || e.session !== bound) return new ChatRefusal("session_ended");
    if (frame.type === "stop") {
      if (!e.running || e.cancelRequested) return null;
      e.cancelRequested = true;
      e.controller?.abort();
      e.session.st.setActivity("Stopping…");
      const revision = e.draft.revision;
      let cancelled = await this.ports.cancel(revision).catch(() => false);
      // A dispatched CLI may not have published its pending revision yet. Recheck once;
      // a cancellation is never a retry of the model request.
      if (!cancelled && e.running && e.draft.revision === revision) {
        await new Promise(resolve => setTimeout(resolve, 300));
        if (e.running && e.draft.revision === revision) cancelled = await this.ports.cancel(revision).catch(() => false);
      }
      if (!cancelled && e.running) { e.cancelRequested = false; return new ChatRefusal("not_running", "Could not confirm cancellation. Wait for the current request to settle."); }
      return null;
    }
    if (frame.type !== "send") return new ChatRefusal("invalid_frame", "This skill chat only accepts text messages and Stop.");
    if (frame.clientId && e.seen.has(frame.clientId)) return null;
    if (e.running || !this.ports.canStart()) return new ChatRefusal("turn_running");
    if (e.uncertain || e.draft.folder) return new ChatRefusal("session_ended", "Check the saved draft before sending again.");
    if (e.draft.messages.length >= 512) return new ChatRefusal("invalid_frame", "The conversation limit was reached. Review and save the draft or start over.");
    if (frame.creator?.revision !== e.draft.revision) return new ChatRefusal("invalid_frame", "The draft changed. Check it again before sending.");
    if (Boolean(e.draft.restartRequired) !== Boolean(frame.creator?.restart)) return new ChatRefusal("invalid_frame", "Confirm continuing in a new session first.");
    if (frame.images?.length) return new ChatRefusal("image_not_allowed");
    const message = frame.text.trim();
    if (!message || message.length > 1800 || /^\s*\//.test(message)) return new ChatRefusal("invalid_frame", "Enter a message of up to 1,800 characters.");
    this.begin(e, message, frame.clientId, undefined, frame.creator);
    return null;
  }

  private begin(e: Entry, message: string, clientId?: string, researchTopic?: string, options?: Extract<ChatClientFrame, { type: "send" }>["creator"], mode: "chat" | "build" = "chat"): void {
    e.running = true;
    e.cancelRequested = false;
    const controller = new AbortController();
    e.controller = controller;
    const { session, draft } = e;
    const turnStart = session.items.length;
    const request: CreatorTurn = { action: "nativeTurn", mode, revision: draft.revision, message,
      ...(draft.messages.length === 0 && e.selection.base ? { base: e.selection.base } : {}), ...(draft.messages.length === 0 && e.selection.source ? { source: e.selection.source } : {}), ...(options?.restart ? { restart: true } : {}), ...(researchTopic ? { researchTopic } : {}), ...(options?.reference ? { reference: options.reference } : {}), ...(options?.librarySkill ? { librarySkill: options.librarySkill } : {}) };
    session.setStatus("starting");
    session.st.setActivity("Starting Claude Code…");
    let accepted = false;
    if (clientId) e.seen.add(clientId);
    const accept = (): void => {
      if (accepted) return;
      accepted = true;
      session.add({ kind: "user", id: `u-${randomUUID()}`, text: message, ts: Date.now() });
      session.setStatus("running");
    };
    let openedText = false;
    const stream = (line: string): void => {
      if (!line.startsWith("LW_CREATOR ")) return;
      const payload = line.slice("LW_CREATOR ".length);
      let raw: unknown;
      try { raw = JSON.parse(payload); } catch { return; }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const value = raw as Record<string, unknown>;
      if (value.type === "system" && value.subtype === "status") {
        const activity = ({ chatting: "Talking with Claude", grouping: "Reviewing learnings", drafting: "Drafting", researching: "Researching public sources", checking: "Checking the draft" } as Record<string, string>)[String(value.status)];
        if (activity) { accept(); session.st.setActivity(e.cancelRequested ? "Stopping…" : activity); }
        return;
      }
      const event = parseCliLine(payload);
      if (event.kind === "stream") {
        accept();
        if (event.event.type === "message_start") openedText = false;
        if (event.event.type === "content_block_start") openedText = true;
        if (event.event.type === "content_block_delta" && !openedText) {
          const id = `creator-${randomUUID()}`;
          session.feed({ kind: "stream", event: { type: "message_start", messageId: id } });
          session.feed({ kind: "stream", event: { type: "content_block_start", index: event.event.index ?? 0, blockType: "text" } });
          openedText = true;
        }
        session.feed(event);
      } else if ((event.kind === "assistant" && event.blocks.every(block => block.type === "tool_use" && ["WebSearch", "WebFetch"].includes(block.name))) ||
          (event.kind === "user_replay" && event.toolResults.length > 0)) {
        accept(); session.feed(event);
      }
    };
    void this.ports.turn(request, stream, controller.signal).then(next => {
      if (!next || next.revision <= draft.revision) throw new Error("unconfirmed turn");
      if (next.messages.length > draft.messages.length) accept();
      e.draft = next;
      e.selection = { base: next.base, source: next.source };
      const matchedHistory = draft.messages.every((message, i) => next.messages[i]?.role === message.role && next.messages[i]?.text === message.text);
      const projected = messages(next, session.items);
      // Streaming activity is provisional. Only a durable reply containing this exact input
      // acknowledges the composer send and permits it to clear the recovery copy.
      const input = projected[draft.messages.length];
      const confirmed = matchedHistory && input?.kind === "user" && input.text === message;
      if (confirmed && clientId) input.clientId = clientId;
      const transcript = matchedHistory ? projected.slice(draft.messages.length) : projected;
      // Native tools stay with this turn; older tools remain in their earlier positions.
      const tools = session.items.slice(turnStart).filter(item => item.kind === "tool");
      if (transcript.at(-1)?.kind === "assistant_text") transcript.splice(transcript.length - 1, 0, ...tools);
      session.replaceTranscript(matchedHistory ? [...session.items.slice(0, turnStart), ...transcript] : transcript);
      session.setCreatorState(next.revision);
      if (clientId && !confirmed) session.refuseSend(new ChatRefusal("spawn_failed", "The message was not accepted. Check the draft before retrying."), clientId);
    }).catch((error: unknown) => {
      const notice = controller.signal.aborted ? "Stop was requested. Check the saved draft before continuing." : error instanceof CreatorTurnBlocked ? error.message : "Could not confirm the request. Check the saved draft before sending again.";
      e.uncertain = true;
      session.setCreatorState(draft.revision, true);
      session.replaceTranscript(session.items.slice(0, turnStart));
      session.addNotice(notice, "warn");
      if (clientId) session.refuseSend(new ChatRefusal("spawn_failed", notice), clientId);
    }).finally(() => {
      e.running = false;
      e.controller = undefined;
      session.st.setActivity(null);
      session.setStatus("idle");
    });
  }
}
