/*
 * chat-session-transcript.ts — the items of ONE chat and the frames that keep every attached client in step
 * (FR-01.86, AC-3..AC-7, E-4, E-8, E-13). `ChatSession` (chat-session.ts) adds what the client program does.
 */
import type { OlderCursor } from "./chat-history-load.js";
import { CHAT_LIMITS, clipBytes } from "./chat-limits.js";
import { SessionBudget } from "./chat-budget.js";
import type { ChatItem, ChatMeta, ChatServerFrame } from "./chat-types.js";

export type FrameListener = (frame: ChatServerFrame) => void;
type Without<T, K extends string> = T extends unknown ? Omit<T, K> : never;
type FrameBody = Without<Exclude<ChatServerFrame, { type: "error" }>, "seq">;

export abstract class ChatTranscript {
  readonly items: ChatItem[] = [];
  private readonly byId = new Map<string, ChatItem>();
  protected readonly listeners = new Set<FrameListener>();
  private seq = 0;
  private readonly budget = new SessionBudget();
  private seeded = 0;
  protected older: OlderCursor | null = null; // where the conversation before the seed ends (set with the seed)
  protected interrupted = false; // the seeded conversation ends in a turn that was cut off; a new turn ends that
  turnSeen = false; // a turn has begun in this chat: the earlier conversation no longer ends it

  abstract meta(): ChatMeta;
  abstract snapshot(): ChatServerFrame;

  get currentSeq(): number { return this.seq; }
  get listenerCount(): number { return this.listeners.size; }
  getItem(id: string): ChatItem | undefined { return this.byId.get(id); }
  hasPending(): boolean { return this.items.some((i) => (i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending"); }

  emit(body: FrameBody): void {
    this.seq++;
    this.deliver({ ...body, seq: this.seq } as ChatServerFrame);
  }

  protected deliver(frame: ChatServerFrame): void {
    for (const l of this.listeners) {
      try { l(frame); } catch { /* a dead socket must not break the session */ }
    }
  }

  add(item: ChatItem, seeding = false): void {
    this.byId.set(item.id, item);
    this.items.push(item);
    if (!seeding) this.emit({ type: "item_added", item: structuredClone(item) }); // seeded items are in the first snapshot, no frame goes to anybody
    if (!seeding && item.kind === "user") this.newTurn();
    this.budget.track(item);
    if (!seeding) this.enforceBudget();
  }

  /** Put the earlier conversation (chat-history.ts) in, or swap the seed (a failed read's warning) for a later result; refused once a live item exists (E-8). Attached pages get a fresh snapshot. */
  seed(items: ChatItem[], older: OlderCursor | null = null, interrupted = false): void {
    if (this.hasLiveItem) return;
    this.older = older;
    this.interrupted = interrupted;
    for (const old of this.items.splice(0, this.seeded)) { this.byId.delete(old.id); this.budget.drop(old.id); }
    for (const i of items) this.add(i, true);
    this.seeded = items.length; this.enforceBudget();
    this.seq++; this.deliver(this.snapshot());
  }

  /** A separately persisted, operator-owned conversation provides an authoritative transcript. */
  replaceTranscript(items: ChatItem[],older?:OlderCursor): void {
    this.older=older??null;
    for (const old of this.items.splice(0)) { this.byId.delete(old.id); this.budget.drop(old.id); }
    for (const item of items) this.add(item, true);
    this.seeded = items.length;
    this.enforceBudget();
    this.seq++;
    this.deliver(this.snapshot());
  }

  /** Something beyond the earlier conversation exists: the session is in use. With only the seed it is as unused as an empty one (E-4). */
  get hasLiveItem(): boolean { return this.items.length > this.seeded; } get isEmpty(): boolean { return !this.hasLiveItem; }

  /** A user message is in this conversation, earlier ones included (E-6: the start text goes only into one that has none). */
  get hasUserMessage(): boolean { return this.items.some((i) => i.kind === "user"); }

  /** Retained bytes of the whole conversation (E-13). */
  get retainedBytes(): number { return this.budget.total; }

  /** Change an item and tell the clients; `appendText` is the streaming path (only the new text travels). */
  patch(id: string, patch: Partial<ChatItem>, appendText?: string): void {
    const item = this.byId.get(id);
    if (!item) return;
    Object.assign(item, patch);
    if (appendText !== undefined && (item.kind === "assistant_text" || item.kind === "thinking")) item.text += appendText;
    this.emit({ type: "item_updated", id, kind: item.kind, ...(appendText !== undefined ? { appendText } : {}), ...(Object.keys(patch).length > 0 ? { patch } : {}) });
    if (Object.keys(patch).length > 0) this.budget.track(item);
    else if (appendText !== undefined) this.budget.grow(id, appendText);
    if (appendText !== undefined || Object.keys(patch).length > 0) this.enforceBudget();
  }

  setToolResult(id: string, raw: string, isError: boolean): void {
    const { text, truncated } = clipBytes(raw, CHAT_LIMITS.toolResultBytes);
    this.patch(id, { status: isError ? "error" : "done", result: text, ...(truncated ? { truncated: true } : {}) });
  }

  /** Over the session budget the oldest bodies become stubs (chat-budget.ts, E-13). */
  private enforceBudget(): void {
    if (this.budget.total <= CHAT_LIMITS.sessionBudgetBytes) return;
    for (const { id, patch } of this.budget.evict(this.items)) {
      this.emit({ type: "item_updated", id, kind: this.byId.get(id)?.kind ?? "notice", patch });
    }
  }

  /** A new turn has begun: the old one no longer ends the conversation. */
  private newTurn(): void {
    this.turnSeen = true;
    if (!this.interrupted) return;
    this.interrupted = false;
    this.emitStatus();
  }

  /** The session file proved unchanged after all (chat-history-rejudge.ts): say it, unless a turn has begun meanwhile. */
  markInterrupted(): void {
    if (this.turnSeen) return;
    this.interrupted = true;
    this.emitStatus();
  }

  /** A change of the meta that is not a change of the status. */
  emitStatus(): void { this.emit({ type: "status", meta: this.meta() }); }

  expirePending(state: "expired" | "withdrawn" = "expired"): void { for (const i of this.items) if ((i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending") this.patch(i.id, { state }); }
}
