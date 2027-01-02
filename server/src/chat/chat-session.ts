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

import { CHAT_LIMITS } from "./chat-limits.js";
import { assertNotClear } from "./chat-clear-check.js";
import { CommandState } from "./chat-command-state.js";
import { UserMessages } from "./chat-user-messages.js";
import { SessionTools } from "./chat-tool-access.js";
import type { ChatDriver, ChatReader } from "./chat-driver.js";
import { isSwChatId, isSwSilentStatus } from "./chat-sw.js";
import { driverFor } from "./chat-drivers.js";
import { ChatControls, type ControlKind } from "./chat-session-controls.js";
import { answerQuestion, decidePermission, decidePlan } from "./chat-requests.js";
import type { SessionSignal } from "./chat-reducer.js";
import { ChatTranscript, type FrameListener } from "./chat-session-transcript.js";
import { SessionStatus, stoppedTaskPatches } from "./chat-session-status.js";
import { checkMode, checkModel } from "./chat-value-check.js";
import { ChatRefusal, isChatMode, type ChatEndReason, type ChatMeta, type ChatMode, type ChatServerFrame, type ChatStatus } from "./chat-types.js";

export type { FrameListener };

export class ChatSession extends ChatTranscript {
  readonly tools = new SessionTools(() => this.emitStatus());
  bindTools(restricted: boolean, write: (line: string) => void) {
    this.tools.reset(restricted, this.driver.capabilities.toolAccess ? id => write(this.driver.toolStatus(id)) : undefined);
  }
  private readonly reducer: ChatReader;
  readonly controls: ChatControls; // control requests we sent and still await an answer for (chat-session-controls.ts)
  /** The slash commands on offer (unit 3b). */
  readonly cmds = new CommandState((commands) => this.emit({ type: "commands", commands }), () => this.now());
  readonly msgs: UserMessages; // what the CLI confirmed of the user's messages, and taking a waiting one back (chat-user-messages.ts)
  readonly driver: ChatDriver; // the client behind the chat (chat-driver.ts)
  /** The session id the task is bound to; a start line with another one ends the chat (E-7). */
  boundSessionId: string | null = null;
  /** True while the child's handshake is pending, whatever the status says (chat-handshake.ts). */
  handshaking: () => boolean = () => false;
  onTurn?: (running: boolean) => void; // a turn began, or it or the process ended
  private diagnosticItems = 0;
  /** Activity text, background tasks and the unknown-line kinds (chat-session-status.ts). */
  readonly st = new SessionStatus(() => this.emit({ type: "status", meta: this.meta() }), () => this.now(), () => this.status === "running");
  private status: ChatStatus = "idle";
  private model: string | null = null;
  private selectedModel = false;
  private modelFromDefault = false; // the model is the default's, not a choice: a newly saved default replaces it
  private startedOnDefault?: boolean; // the running process was started without a model chosen by hand
  private mode: ChatMode | null = null;
  private sessionId: string | null = null;
  private endedReason: ChatEndReason | undefined;
  private unknownLines = 0;
  private hostDefaultModel?: string; // what "Default" stands for while Settings names no model

  constructor(readonly taskId: string, readonly now: () => number = Date.now, driver: ChatDriver = driverFor()) {
    super();
    // In this order: the messages and controls ask the driver.
    this.driver = driver;
    this.msgs = new UserMessages(this);
    this.controls = new ChatControls(driver);
    this.reducer = driver.reader(this);
  }

  // ---- meta, frames --------------------------------------------------------------------------
  meta(): ChatMeta {
    return { taskId: this.taskId, status: this.status, model: this.model, mode: this.mode, sessionId: this.sessionId, unknownLines: this.unknownLines, ...(this.driver.client === "codex" ? { client: "codex" as const } : {}), ...(this.hostDefaultModel ? { hostDefaultModel: this.hostDefaultModel } : {}), ...(this.startedOnDefault !== undefined ? { startedOnDefault: this.startedOnDefault } : {}), ...this.st.forMeta(), ...this.tools.meta(), ...(this.msgs.takeBack.unsupported || !this.driver.capabilities.takeBack ? { takeBackUnavailable: true } : {}), ...(this.endedReason ? { endedReason: this.endedReason } : {}), ...(this.interrupted ? { interrupted: true } : {}) };
  }

  get isEnded(): boolean { return this.status === "ended"; } get isRunning(): boolean { return this.status === "running"; }
  hasUnconfirmedSend(): boolean { return this.msgs.awaiting; } // a written message the CLI has not confirmed: a turn is starting (R-19b)

  snapshot(): ChatServerFrame {
    return { type: "snapshot", seq: this.currentSeq, meta: this.meta(), items: structuredClone(this.items), olderBefore: this.older?.before ?? null, olderToken: this.older?.token ?? null, ...this.cmds.forSnapshot() };
  }

  /** Attach a listener; it gets the snapshot first, then every later frame. */
  subscribe(fn: FrameListener): () => void {
    this.cmds.refresh(); // before the new listener: the tabs already open get the frame, the new one a snapshot that has the list
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => void this.listeners.delete(fn);
  }


  // ---- used by the reducer -------------------------------------------------------------------

  setStatus(status: ChatStatus): void {
    if (this.status === "ended" || this.status === status) return;
    this.status = status;
    if (status === "running") { this.interrupted = false; this.turnSeen = true; }
    if (status !== "starting") this.onTurn?.(status === "running");
    this.st.syncClock();
    this.emit({ type: "status", meta: this.meta() });
  }

  setConfirmed(model: string | null, mode: string | null, sessionId: string | null): void {
    if (model !== null) { this.model = model; this.modelFromDefault = false; }
    if (mode !== null) this.mode = isChatMode(mode) ? mode : null;
    if (sessionId !== null) this.sessionId = sessionId;
    this.emit({ type: "status", meta: this.meta() });
  }

  noteUnknown(reason: string, sample: string): void {
    this.unknownLines++;
    const said = this.diagnosticItems < CHAT_LIMITS.diagnosticItems ? this.st.noticeFor(reason, sample) : null; // one quiet line per kind of status line (E-8)
    const notice = isSwChatId(this.taskId) && isSwSilentStatus(reason) ? null : said;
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


  /** One line of the child; `feed` puts its event into the session, a signal ends the chat. */
  read(line: string): unknown { return this.reducer.read(line); }
  feed(event: unknown): SessionSignal | null { return this.reducer.apply(event); }
  oversize(): SessionSignal | null { return this.reducer.oversize?.() ?? null; }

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

  static checkMode(mode: string): ChatMode { return checkMode(mode); } static checkModel(model: string): string { return checkModel(model); } dropModel(): void { this.model = null; this.modelFromDefault = false; } // chat-value-check.ts; dropModel: a remembered model the CLI no longer offers
  /** null: the client needs no line, the change is confirmed here. */
  setMode(raw: string): string | null {
    const mode = ChatSession.checkMode(raw);
    this.assertLive();
    const line = this.controls.mode(mode);
    if (line === null) this.setConfirmed(null, mode, null);
    return line;
  }

  setModel(model: string): string | null {
    const clean = ChatSession.checkModel(model);
    this.assertLive();
    const line = this.controls.model(clean);
    this.startedOnDefault = false; // changed on the running process
    if (line === null) this.setConfirmed(clean, null, null);
    return line;
  }

  /**
   * Before a process exists: remember the mode / model the next start uses (AC-13) and tell the attached tabs (E-6).
   * While a start is under way the value would be lost, so it is refused like a change during a turn.
   */
  applyDefaults(prefs: import("./chat-defaults.js").ChatDefaults): void {
    this.hostDefaultModel = prefs.fallback;
    if (!this.mode) this.storeStartValue("mode",prefs.mode);
    if (!this.selectedModel && (!this.model || this.modelFromDefault) && (prefs.model ?? null) !== this.model && this.status !== "starting") {
      this.model = prefs.model ? ChatSession.checkModel(prefs.model) : null;
      this.modelFromDefault = this.model !== null;
      this.emit({ type: "status", meta: this.meta() });
    }
    if (prefs.unavailable && !this.getItem("chat-default-unavailable"))
      this.add({kind:"notice",id:"chat-default-unavailable",level:"warn",text:"A configured chat default is unavailable. Check the model and mode before sending."});
  }

  storeStartValue(kind: "mode" | "model", raw: string | null): void {
    if (this.status === "starting") throw new ChatRefusal("turn_running", `the ${kind} changes between turns`);
    if (kind === "mode") this.mode = ChatSession.checkMode(raw ?? "");
    else { this.model = raw === null ? null : ChatSession.checkModel(raw); this.selectedModel = true; this.modelFromDefault = false; } // null clears the stored start model: the process starts without a model argument (E-17)
    this.emit({ type: "status", meta: this.meta() });
  }

  /** A process is about to be started with the session's model. */
  noteStart(): void { this.startedOnDefault = this.model === null || this.modelFromDefault; }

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
    this.onTurn?.(false);
    this.st.syncClock();
    this.emit({ type: "status", meta: this.meta() });
  }

  private assertLive(): void {
    if (this.status === "ended") throw new ChatRefusal("session_ended");
  }
}
