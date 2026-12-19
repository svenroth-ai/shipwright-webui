/*
 * chat-session.ts — the state of ONE chat: the item list, the status, what the
 * CLI confirmed, the pending requests, and the frames that keep every attached
 * client in step (FR-01.86, AC-3..AC-7, AC-12, E-10, E-13).
 *
 * Pure: no process, no socket. The manager writes the stdin lines this class
 * returns and feeds it what the CLI printed (`feed`, see chat-reducer.ts).
 * Every frame carries a per-session sequence number; a snapshot names the
 * sequence it includes, so a client that connects mid-stream can tell which
 * live frames it has already seen.
 */
import { randomUUID } from "node:crypto";

import { CHAT_LIMITS, clip, clipBytes } from "./chat-limits.js";
import { encodeAllow, encodeDeny, encodeInterrupt, encodeSetModel, encodeSetPermissionMode, encodeUserMessage, type CliEvent } from "./chat-protocol.js";
import { CliEventReducer, type SessionSignal } from "./chat-reducer.js";
import { SessionBudget } from "./chat-budget.js";
import { ChatRefusal, isChatMode, type ChatEndReason, type ChatItem, type ChatMeta, type ChatMode, type ChatServerFrame, type ChatStatus } from "./chat-types.js";

export type FrameListener = (frame: ChatServerFrame) => void;
type Without<T, K extends string> = T extends unknown ? Omit<T, K> : never;
type FrameBody = Without<Exclude<ChatServerFrame, { type: "error" }>, "seq">;
type Kind<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;

const KEEP_PLANNING = "The user wants to keep planning. Do not start implementing yet.";
const DENIED = "The user denied this tool call.";

export class ChatSession {
  readonly items: ChatItem[] = [];
  private readonly byId = new Map<string, ChatItem>();
  private readonly listeners = new Set<FrameListener>();
  private readonly reducer = new CliEventReducer(this);
  /** Control requests we sent and still await an answer for: request id -> what they change. */
  private readonly controls = new Map<string, "model" | "mode" | "interrupt">();
  private seq = 0;
  private readonly budget = new SessionBudget();
  private diagnosticItems = 0;
  private status: ChatStatus = "idle";
  private model: string | null = null;
  private mode: ChatMode | null = null;
  private sessionId: string | null = null;
  private endedReason: ChatEndReason | undefined;
  private unknownLines = 0;

  constructor(readonly taskId: string, private readonly now: () => number = Date.now) {}

  // ---- meta, frames --------------------------------------------------------------------------
  meta(): ChatMeta {
    return { taskId: this.taskId, status: this.status, model: this.model, mode: this.mode, sessionId: this.sessionId, unknownLines: this.unknownLines, ...(this.endedReason ? { endedReason: this.endedReason } : {}) };
  }

  get currentSeq(): number { return this.seq; }
  get isEnded(): boolean { return this.status === "ended"; }
  get isRunning(): boolean { return this.status === "running"; }
  getItem(id: string): ChatItem | undefined { return this.byId.get(id); }
  hasPending(): boolean { return this.items.some((i) => (i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending"); }

  snapshot(): ChatServerFrame {
    return { type: "snapshot", seq: this.seq, meta: this.meta(), items: structuredClone(this.items) };
  }

  /** Attach a listener; it gets the snapshot first, then every later frame. */
  subscribe(fn: FrameListener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => void this.listeners.delete(fn);
  }

  get listenerCount(): number { return this.listeners.size; }

  emit(body: FrameBody): void {
    this.seq++;
    const frame = { ...body, seq: this.seq } as ChatServerFrame;
    for (const l of this.listeners) {
      try {
        l(frame);
      } catch {
        /* a dead socket must not break the session */
      }
    }
  }

  // ---- used by the reducer -------------------------------------------------------------------
  add(item: ChatItem): void {
    this.byId.set(item.id, item);
    this.items.push(item);
    this.emit({ type: "item_added", item: structuredClone(item) });
    this.budget.track(item);
    this.enforceBudget();
  }

  get isEmpty(): boolean { return this.items.length === 0; }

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

  setStatus(status: ChatStatus): void {
    if (this.status === "ended" || this.status === status) return;
    this.status = status;
    this.emit({ type: "status", meta: this.meta() });
  }

  setConfirmed(model: string | null, mode: string | null, sessionId: string | null): void {
    if (model !== null) this.model = model;
    if (mode !== null) this.mode = isChatMode(mode) ? mode : null;
    if (sessionId !== null) this.sessionId = sessionId;
    this.emit({ type: "status", meta: this.meta() });
  }

  noteUnknown(reason: string, sample: string): void {
    this.unknownLines++;
    if (this.diagnosticItems < CHAT_LIMITS.diagnosticItems) {
      this.diagnosticItems++;
      this.addNotice(`The CLI sent something this version does not understand (${clip(reason, 80)}): ${clip(sample, 120)}`, "warn");
    } else this.emit({ type: "status", meta: this.meta() });
  }

  addNotice(text: string, level: "info" | "warn" | "error" = "info"): void {
    this.add({ kind: "notice", id: `n-${randomUUID()}`, text, level });
  }

  /** The CLI's answer to a control request of ours; undefined when it was not one we track (the echo of a response). */
  takeControl(requestId: string): "model" | "mode" | "interrupt" | undefined {
    const kind = this.controls.get(requestId);
    this.controls.delete(requestId);
    return kind;
  }

  dequeueUser(): void {
    const q = this.items.find((i): i is Kind<"user"> => i.kind === "user" && i.queued === true);
    if (q) this.patch(q.id, { queued: false });
  }

  clearQueued(): void {
    for (const i of this.items) if (i.kind === "user" && i.queued) this.patch(i.id, { queued: false });
  }

  expirePending(): void {
    for (const i of this.items) {
      if ((i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending") this.patch(i.id, { state: "expired" });
    }
  }

  /** The CLI reported one line; returns a signal when the session must be ended (bypass, incompatible CLI). */
  feed(ev: CliEvent): SessionSignal | null {
    return this.reducer.handle(ev);
  }

  // ---- the user's side: each returns the stdin line the manager writes ----------------------------
  addUserMessage(text: string, imagePaths: string[] = []): string {
    this.assertLive();
    const clean = text.trim();
    const names = imagePaths.map((p) => p.replace(/^.*[\\/]/, ""));
    this.add({ kind: "user", id: `u-${randomUUID()}`, text: clean, ts: this.now(), ...(names.length > 0 ? { images: names } : {}), ...(this.status === "running" ? { queued: true } : {}) });
    const attach = imagePaths.map((p) => `[Attached image: ${p}]`).join("\n");
    return encodeUserMessage(attach === "" ? clean : `${clean}${clean === "" ? "" : "\n\n"}${attach}`);
  }

  decidePermission(id: string, decision: "allow" | "deny", message?: string, remember = false): string {
    const item = this.pendingOf(id, "permission");
    if (decision === "deny") {
      const msg = message?.trim() || DENIED;
      this.patch(id, { state: "denied", message: msg });
      return encodeDeny(id, msg);
    }
    this.patch(id, { state: "allowed" });
    return encodeAllow(id, item.input, remember ? item.suggestions : undefined);
  }

  answerQuestion(id: string, answers: Record<string, string>): string {
    const item = this.pendingOf(id, "question");
    const known = new Set(item.questions.map((q) => q.question));
    const clean: Record<string, string> = {};
    for (const [q, a] of Object.entries(answers)) if (known.has(q) && typeof a === "string") clean[q] = clip(a, CHAT_LIMITS.textChars);
    if (Object.keys(clean).length === 0) throw new ChatRefusal("invalid_frame", "the answer names none of the questions");
    this.patch(id, { state: "answered", answers: clean });
    return encodeAllow(id, { questions: item.questions, answers: clean });
  }

  decidePlan(id: string, approve: boolean): string {
    const item = this.pendingOf(id, "plan");
    this.patch(id, { state: approve ? "approved" : "rejected" });
    return approve ? encodeAllow(id, item.input) : encodeDeny(id, KEEP_PLANNING);
  }

  /** Interrupt the turn. A request still waiting for the human cannot be answered afterwards. */
  interrupt(): string {
    this.assertLive();
    this.expirePending();
    const id = `int-${randomUUID()}`;
    this.controls.set(id, "interrupt");
    this.clearQueued(); // an interrupt drops what was waiting behind the turn
    return encodeInterrupt(id);
  }

  /** Pure checks, run BEFORE any state check so an unknown mode or model always answers the same code. */
  static checkMode(mode: string): ChatMode {
    if (!isChatMode(mode)) throw new ChatRefusal("invalid_mode", "mode must be one of default, acceptEdits, auto, plan");
    return mode;
  }

  static checkModel(model: string): string {
    const clean = model.trim();
    if (clean === "" || clean.length > 100 || !/^[A-Za-z0-9._:\-[\]]+$/.test(clean)) throw new ChatRefusal("invalid_model");
    return clean;
  }

  setMode(raw: string): string {
    const mode = ChatSession.checkMode(raw);
    this.assertLive();
    const id = `mode-${randomUUID()}`;
    this.controls.set(id, "mode");
    return encodeSetPermissionMode(id, mode);
  }

  setModel(model: string): string {
    const clean = ChatSession.checkModel(model);
    this.assertLive();
    const id = `model-${randomUUID()}`;
    this.controls.set(id, "model");
    return encodeSetModel(id, clean);
  }

  /** After an end: the same conversation, ready for a new process (resume). Items stay; controls and pending state do not. */
  revive(): void {
    if (this.status !== "ended") return;
    this.status = "idle";
    this.endedReason = undefined;
    this.controls.clear();
    this.emit({ type: "status", meta: this.meta() });
  }

  /** End the session: nothing pending can be answered any more. */
  end(reason: ChatEndReason, detail?: string): void {
    if (this.status === "ended") return;
    this.expirePending();
    for (const i of this.items) {
      if (i.kind === "tool" && i.status === "running") this.patch(i.id, { status: "error" });
      if ((i.kind === "assistant_text" || i.kind === "thinking") && !i.done) this.patch(i.id, { done: true });
    }
    this.clearQueued();
    this.endedReason = reason;
    if (detail) this.addNotice(detail, reason === "closed" || reason === "task_closed" || reason === "stopped" || reason === "server_shutdown" || reason === "idle_timeout" ? "info" : "error");
    this.status = "ended";
    this.emit({ type: "status", meta: this.meta() });
  }

  private assertLive(): void {
    if (this.status === "ended") throw new ChatRefusal("session_ended");
  }

  /** An id of the matching kind that is still pending; first answer wins (E-10). */
  private pendingOf<K extends "permission" | "question" | "plan">(id: string, kind: K): Kind<K> {
    this.assertLive();
    const item = this.byId.get(id);
    if (!item || item.kind !== kind) throw new ChatRefusal("unknown_item");
    if ((item as { state: string }).state !== "pending") throw new ChatRefusal("already_decided");
    return item as Kind<K>;
  }
}
