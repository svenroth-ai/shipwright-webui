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

import type { OlderCursor } from "./chat-history-load.js";
import { CHAT_LIMITS, clipBytes } from "./chat-limits.js";
import { assertNotClear } from "./chat-clear-check.js";
import { CommandState } from "./chat-command-state.js";
import { UserMessages } from "./chat-user-messages.js";
import { SessionTools } from "./chat-tool-access.js";
import type { ChatDriver, ChatReader } from "./chat-driver.js"; import { driverFor } from "./chat-drivers.js";
import { ChatControls, type ControlKind } from "./chat-session-controls.js";
import { answerQuestion, decidePermission, decidePlan } from "./chat-requests.js";
import type { SessionSignal } from "./chat-reducer.js";
import { SessionBudget } from "./chat-budget.js";
import { SessionStatus, stoppedTaskPatches } from "./chat-session-status.js";
import { checkMode, checkModel } from "./chat-value-check.js";
import { ChatRefusal, isChatMode, type ChatEndReason, type ChatItem, type ChatMeta, type ChatMode, type ChatServerFrame, type ChatStatus } from "./chat-types.js";

export type FrameListener = (frame: ChatServerFrame) => void;
type Without<T, K extends string> = T extends unknown ? Omit<T, K> : never;
type FrameBody = Without<Exclude<ChatServerFrame, { type: "error" }>, "seq">;

export class ChatSession {
  readonly tools = new SessionTools(() => this.emitStatus());
  bindTools(restricted: boolean, write: (line: string) => void) {
    this.tools.reset(restricted, this.driver.capabilities.toolAccess ? id => write(this.driver.toolStatus(id)) : undefined);
  }
  readonly items: ChatItem[] = [];
  private readonly byId = new Map<string, ChatItem>();
  private readonly listeners = new Set<FrameListener>();
  private readonly reducer: ChatReader;
  readonly controls: ChatControls; // control requests we sent and still await an answer for (chat-session-controls.ts)
  /** The slash commands on offer (unit 3b). */
  readonly cmds = new CommandState((commands) => this.emit({ type: "commands", commands }), () => this.now());
  readonly msgs: UserMessages; // what the CLI confirmed of the user's messages, and taking a waiting one back (chat-user-messages.ts)
  readonly driver: ChatDriver; // the client behind the chat (chat-driver.ts)
  /** The session id the task is bound to; a start line with another one ends the chat (E-7). */
  boundSessionId: string | null = null;
  private seq = 0;
  private readonly budget = new SessionBudget();
  private diagnosticItems = 0;
  /** Activity text, background tasks and the unknown-line kinds (chat-session-status.ts). */
  readonly st = new SessionStatus(() => this.emit({ type: "status", meta: this.meta() }), () => this.now(), () => this.status === "running");
  private status: ChatStatus = "idle";
  private model: string | null = null;
  private selectedModel = false;
  get hasModelSelection(): boolean { return this.selectedModel; }
  private mode: ChatMode | null = null;
  private sessionId: string | null = null;
  private endedReason: ChatEndReason | undefined;
  private unknownLines = 0;
  private seeded = 0;
  private older: OlderCursor | null = null; // where the conversation before the seed ends (set with the seed)
  private interrupted = false; // the seeded conversation ends in a turn that was cut off; a new turn ends that
  turnSeen = false; // a turn has begun in this chat: the earlier conversation no longer ends it

  constructor(readonly taskId: string, readonly now: () => number = Date.now, driver: ChatDriver = driverFor()) { // below, in this order: the messages and controls ask the driver
    this.driver = driver; this.msgs = new UserMessages(this); this.controls = new ChatControls(driver); this.reducer = driver.reader(this); }

  // ---- meta, frames --------------------------------------------------------------------------
  meta(): ChatMeta {
    return { taskId: this.taskId, status: this.status, model: this.model, mode: this.mode, sessionId: this.sessionId, unknownLines: this.unknownLines, ...this.st.forMeta(), ...this.tools.meta(), ...(this.msgs.takeBack.unsupported || !this.driver.capabilities.takeBack ? { takeBackUnavailable: true } : {}), ...(this.endedReason ? { endedReason: this.endedReason } : {}), ...(this.interrupted ? { interrupted: true } : {}) };
  }

  get currentSeq(): number { return this.seq; }
  get isEnded(): boolean { return this.status === "ended"; } get isRunning(): boolean { return this.status === "running"; }
  getItem(id: string): ChatItem | undefined { return this.byId.get(id); }
  hasUnconfirmedSend(): boolean { return this.msgs.awaiting; } // a written message the CLI has not confirmed: a turn is starting (R-19b)
  hasPending(): boolean { return this.items.some((i) => (i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending"); }

  snapshot(): ChatServerFrame {
    return { type: "snapshot", seq: this.seq, meta: this.meta(), items: structuredClone(this.items), olderBefore: this.older?.before ?? null, olderToken: this.older?.token ?? null, ...this.cmds.forSnapshot() };
  }

  /** Attach a listener; it gets the snapshot first, then every later frame. */
  subscribe(fn: FrameListener): () => void {
    this.cmds.refresh(); // before the new listener: the tabs already open get the frame, the new one a snapshot that has the list
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => void this.listeners.delete(fn);
  }

  get listenerCount(): number { return this.listeners.size; }

  emit(body: FrameBody): void {
    this.seq++;
    this.deliver({ ...body, seq: this.seq } as ChatServerFrame);
  }

  private deliver(frame: ChatServerFrame): void {
    for (const l of this.listeners) {
      try { l(frame); } catch { /* a dead socket must not break the session */ }
    }
  }

  // ---- used by the reducer -------------------------------------------------------------------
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

  setStatus(status: ChatStatus): void {
    if (this.status === "ended" || this.status === status) return;
    this.status = status;
    if (status === "running") { this.interrupted = false; this.turnSeen = true; }
    this.st.syncClock();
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
    const notice = this.diagnosticItems < CHAT_LIMITS.diagnosticItems ? this.st.noticeFor(reason, sample) : null; // one quiet line per kind of status line (E-8)
    if (notice) {
      this.diagnosticItems++;
      this.addNotice(notice.text, notice.level);
    } else this.emit({ type: "status", meta: this.meta() });
  }

  addNotice(text: string, level: "info" | "warn" | "error" = "info", href?: string): void {
    this.add({ kind: "notice", id: `n-${randomUUID()}`, text, level, ...(href ? { href } : {}) });
  }

  takeControl(requestId: string): ControlKind | undefined { return this.controls.take(requestId); }

  /** A user line the CLI printed, and the end of a turn: which message of ours it confirms (E-10). */
  userLine(replay: boolean, text: string | null): void { this.msgs.ledger.userLine(replay, text); }
  turnEnded(localCommand: string | null = null): void { this.msgs.ledger.turnEnded(localCommand); }

  /** The `initialize` request that asks the CLI for its command list (E-1); its answer is read by the reducer. */
  requestCommands(): string { return this.driver.listCommands(this.cmds.ask()); }
  /** The write of that request failed: it is no longer pending. */
  cancelCommands(): void { this.cmds.cancelAsked(); }

  expirePending(state: "expired" | "withdrawn" = "expired"): void { for (const i of this.items) if ((i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending") this.patch(i.id, { state }); }

  read(line: string): unknown { return this.reducer.read(line); } // one line of the child; `feed` puts its event into the session, a signal ends the chat
  feed(event: unknown): SessionSignal | null { return this.reducer.apply(event); }

  // ---- the user's side: each returns the stdin line the manager writes ----------------------------
  hasAccepted(clientId: string): boolean { return this.msgs.accepted.has(clientId); }

  addUserMessage(text: string, imagePaths: string[] = [], clientId?: string): string {
    this.assertLive();
    assertNotClear(text, this.cmds.clearNames); // the second line of E-8: nothing reaches the CLI that clears the conversation
    return this.msgs.add(text, imagePaths, clientId);
  }

  decidePermission(id: string, decision: "allow" | "deny", message?: string, remember = false): string { return decidePermission(this, id, decision, message, remember); }
  answerQuestion(id: string, answers: Record<string, string>): string { return answerQuestion(this, id, answers); }
  decidePlan(id: string, approve: boolean): string { return decidePlan(this, id, approve); }

  get interruptOutstanding(): boolean { return this.controls.interruptOutstanding; }

  clearInterrupts(): void { this.controls.clearInterrupts(); }

  /** Interrupt the turn. A request still waiting for the human cannot be answered afterwards. */
  interrupt(): string {
    this.assertLive();
    this.expirePending("withdrawn"); // the CLI withdraws every open request on an interrupt (W-a)
    // No reset here: the CLI keeps printing the interrupted turn (its complete assistant line, block stops);
    // the result that follows resets, and end() covers a child that never answers.
    return this.controls.interrupt();
  }

  static checkMode(mode: string): ChatMode { return checkMode(mode); } static checkModel(model: string): string { return checkModel(model); } dropModel(): void { this.model = null; } // chat-value-check.ts; dropModel: a remembered model the CLI no longer offers
  setMode(raw: string): string {
    const mode = ChatSession.checkMode(raw);
    this.assertLive();
    return this.controls.mode(mode);
  }

  setModel(model: string): string {
    const clean = ChatSession.checkModel(model);
    this.assertLive();
    return this.controls.model(clean);
  }

  /**
   * Before a process exists: remember the mode / model the next start uses (AC-13) and tell the attached tabs (E-6).
   * While a start is under way the value would be lost, so it is refused like a change during a turn.
   */
  applyDefaults(prefs: import("./chat-defaults.js").ChatDefaults): void {
    if (!this.mode) this.storeStartValue("mode",prefs.mode);
    if (!this.model && !this.selectedModel && prefs.model) this.storeStartValue("model",prefs.model);
    if (prefs.unavailable && !this.getItem("chat-default-unavailable"))
      this.add({kind:"notice",id:"chat-default-unavailable",level:"warn",text:"A configured chat default is unavailable. Check the model and mode before sending."});
  }

  storeStartValue(kind: "mode" | "model", raw: string | null): void {
    if (this.status === "starting") throw new ChatRefusal("turn_running", `the ${kind} changes between turns`);
    if (kind === "mode") this.mode = ChatSession.checkMode(raw ?? "");
    else { this.model = raw === null ? null : ChatSession.checkModel(raw); this.selectedModel = true; } // null clears the stored start model: the process starts without a model argument (E-17)
    this.emit({ type: "status", meta: this.meta() });
  }

  /** After an end: the same conversation, ready for a new process (resume). Items stay; controls and pending state do not. `next` lets a start go straight to `starting` (one status frame, AC-13). */
  revive(next: "idle" | "starting" = "idle"): void {
    if (this.status !== "ended") return;
    this.status = next;
    this.endedReason = undefined;
    this.controls.clear();
    this.msgs.revived();
    this.reducer.endSession();
    this.emit({ type: "status", meta: this.meta() });
  }

  /** End the session: nothing pending can be answered any more. */
  end(reason: ChatEndReason, detail?: string): void {
    if (this.status === "ended") return;
    this.expirePending();
    for (const i of this.items) {
      if (i.kind === "tool" && i.status === "running" && i.task?.status !== "running") this.patch(i.id, { status: "error" }); // a running task is settled below
      if ((i.kind === "assistant_text" || i.kind === "thinking") && !i.done) this.patch(i.id, { done: true });
    }
    this.msgs.ended();
    for (const p of stoppedTaskPatches(this.items)) this.patch(p.id, p.patch); // a task cannot outlive its session
    this.reducer.endSession();
    this.st.endSession();
    this.tools.reset();
    this.endedReason = reason;
    if (detail) this.addNotice(detail, reason === "closed" || reason === "task_closed" || reason === "stopped" || reason === "server_shutdown" || reason === "idle_timeout" || reason === "made_room" || reason === "task_taken" ? "info" : "error");
    this.status = "ended";
    this.st.syncClock();
    this.emit({ type: "status", meta: this.meta() });
  }

  private assertLive(): void {
    if (this.status === "ended") throw new ChatRefusal("session_ended");
  }
}
