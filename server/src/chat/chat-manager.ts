/*
 * chat-manager.ts — one chat per task: the session, its child process, who is
 * attached (FR-01.86, AC-2, AC-6, AC-8, AC-10, E-5, E-6, E-10, E-11, E-12).
 *
 * The one-writer rule (DO-NOT #5) is held here for the chat side: `isLive` is true
 * from the first synchronous line of a start until the child's `exit` event, so
 * the terminal's gates (pty-gate-compose.ts) see a starting chat and a dying one.
 * A start registers its `starting` entry before its first await and re-checks the
 * pty state synchronously right before the spawn (the two race windows of E-6).
 */
import { checkManagedDecision } from "./managed-chat-turn.js";
import { handleManagedFrame, type ManagedHost } from "./chat-manager-managed.js";
import { hostStep } from "./chat-manager-step.js";
import type { TurnHandle, TurnOptions } from "./turn-runner.js";
import type { TurnRequest } from "./turn-wire.js";
import { isConversationKey } from "./assistant-conversation.js";
import { checkStart } from "./chat-checks.js";
import { endText } from "./chat-end-text.js";
import { CommandMemory } from "./chat-command-memory.js";
import { taskImageOk } from "./chat-image-check.js";
import { EndedHints } from "./chat-ended-hint.js";
import { childCallbacks, type ChildCallbacks } from "./chat-manager-child.js";
import { ChatLifecycle, type StartCause } from "./chat-lifecycle.js";
import { isLiveEntry, newEntry, staleRefusal, writeLine, type Entry } from "./chat-manager-entry.js";
import { runStart, type StartHost, type StartOpts } from "./chat-manager-start.js";
import { canConnect, endRemoteOnlyStart, settingSavedForRemote, startWithoutMessage, type RemoteHost } from "./chat-manager-remote.js";
import { ChatRemote } from "./chat-remote.js";
import { OwnExitLedger } from "./chat-own-exit.js";
import type { ChatDeps } from "./chat-deps.js";
import { IdleReaper, killEntry } from "./chat-reaper.js";
import { makeRoom, requireRoom } from "./chat-room.js";
import { takenReasonOf } from "./chat-facts.js";
import { ChatSession, type FrameListener } from "./chat-session.js";
import { ChatRefusal, type ChatEndReason, type ChatClientFrame } from "./chat-types.js";
import { handleClientFrame, type FrameContext } from "./chat-frames.js";
import { isSwChatId, SW_STOP_RUN, swSendRefusal } from "./chat-sw.js";
import { runServerStart, type ServerStartResult } from "./chat-server-start.js";

export class ChatManager {
  private readonly entries = new Map<string, Entry>();
  /** This server's own chat child of a task: the JSONL as it stood at its exit (E-7); outlives the entry. */
  private readonly ownExit: OwnExitLedger;
  private readonly reaper: IdleReaper;
  /** The last command list per folder (unit 3b, E-6). */
  private readonly memory = new CommandMemory();
  /** Why a chat was ended from outside (made room, idle), until its next spawn: the next entry shows it (AC-2). Not kept across a restart. */
  private readonly hints = new EndedHints();
  /** Remote Control of every chat: wish and state live in this store, beside the entries (chat-remote.ts). */
  readonly remote: ChatRemote;
  /** The log line (and record) of every child start and end (chat-lifecycle.ts). */
  readonly lifecycle: ChatLifecycle;
  private readonly child: ChildCallbacks;
  private readonly managed: ManagedHost;
  private readonly host: StartHost & RemoteHost;

  constructor(private readonly deps: ChatDeps) {
    this.remote = new ChatRemote(() => deps.now());
    this.lifecycle = new ChatLifecycle((id) => this.remote.wishOf(id), () => this.remote.choices());
    this.remote.onWishChange = () => this.lifecycle.wishesChanged();
    this.ownExit = new OwnExitLedger(deps);
    this.managed = { deps, entries: () => this.entries.values(), kill: (e) => this.kill(e), discard: (e) => this.discard(e), ensureReaper: () => this.reaper.ensure() };
    this.child = childCallbacks({ now: () => deps.now(), remote: this.remote, lifecycle: this.lifecycle, recordExit: (id) => this.ownExit.record(id), kill: (e) => this.kill(e), discard: (e) => this.discard(e) });
    this.reaper = new IdleReaper(() => this.entries.values(), () => deps.now(), deps.idleMs, killEntry, (id, reason) => this.endTask(id, reason), (id) => isConversationKey(id) ? Promise.resolve(null) : takenReasonOf(deps, id));
    this.host = {
      deps, remote: this.remote, hints: this.hints, lifecycle: this.lifecycle, ownExit: this.ownExit, child: this.child, entries: this.entries,
      ensureReaper: () => this.reaper.ensure(), kill: (e) => this.kill(e), entry: (id) => this.entry(id), isLive: (id) => this.isLive(id),
      dropIfIdle: (e) => this.dropIfIdle(e), ensureProcess: (e, opts) => this.ensureProcess(e, opts), endTask: (id, reason) => this.endTask(id, reason),
    };
  }

  /** True from a start until the child has exited (E-6). */
  isLive(taskId: string): boolean {
    const e = this.entries.get(taskId);
    return e !== undefined && (isLiveEntry(e) || e.managedSettling !== undefined);
  }

  sessionOf(taskId: string): ChatSession | undefined { return this.entries.get(taskId)?.session; }

  /** The session of the task (created empty on first use) with `listener` attached; returns the detach function. */
  attach(taskId: string, listener: FrameListener, onDiscard?: () => void): (() => void) & { session: ChatSession } {
    const e = this.entry(taskId);
    const off = e.session.subscribe(listener);
    if (onDiscard) e.onDiscard.add(onDiscard);
    e.lastActivity = this.deps.now();
    const detach = (): void => {
      off();
      if (onDiscard) e.onDiscard.delete(onDiscard);
      e.lastActivity = this.deps.now();
      this.dropIfIdle(e);
    };
    return Object.assign(detach, { session: e.session });
  }

  /** Like `attach`, once the earlier conversation is in the session: the first snapshot a page gets already holds it. */
  async attachWhenReady(taskId: string, listener: FrameListener, onDiscard?: () => void): Promise<(() => void) & { session: ChatSession }> {
    for (;;) {
      const e = this.entry(taskId);
      const [prefs] = await Promise.all([
        !isConversationKey(taskId) && !isLiveEntry(e) ? this.deps.chatDefaults?.() : undefined,
        e.history.fresh(),
      ]);
      if (prefs && !isLiveEntry(e) && !e.session.isEnded) e.session.applyDefaults(isSwChatId(taskId) ? { ...prefs, model: undefined } : prefs); // 2.0: "Default" stays, each step reads it anew
      if (this.entries.get(taskId) === e) return this.attach(taskId, listener, onDiscard); // synchronous after the check: no gap
    }
  }

  /** The one way an entry leaves the registry; the sockets bound to it are told, so none stays on a dead session. */
  private discard(e: Entry): void {
    if (this.entries.get(e.taskId) === e) this.entries.delete(e.taskId);
    e.history.stop();
    this.closeSockets(e);
  }

  private closeSockets(e: Entry): void {
    const handlers = Array.from(e.onDiscard);
    e.onDiscard.clear();
    for (const fn of handlers) {
      try { fn(); } catch { /* a closing socket never blocks the teardown */ }
    }
  }

  /** Forget an entry nobody needs: no process, no listener, and either ended or never used. Never one that a replacement took over. */
  private dropIfIdle(e: Entry): void {
    if (this.entries.get(e.taskId) !== e || e.holds) return;
    if (isLiveEntry(e) || e.managedSettling || e.session.listenerCount > 0) return;
    if (isConversationKey(e.taskId) || e.session.isEnded || (e.proc === null && e.session.isEmpty)) this.discard(e);
  }

  private entry(taskId: string): Entry {
    let e = this.entries.get(taskId);
    if (!e) {
      e = newEntry(this.deps, this.memory, taskId, () => this.hints.itemOf(taskId), this.hints.keptOf(taskId), () => this.ownExit.fingerprint(taskId));
      if (isConversationKey(taskId)) {
        e.history.stop();
        const history=this.deps.assistantConversations?.history(taskId);
        e.session.replaceTranscript(history?.items??[],history?.older);
      }
      if (!isConversationKey(taskId)) this.lifecycle.applyRestored(taskId, e.session); // mode and model from before a restart
      this.entries.set(taskId, e);
    }
    return e;
  }

  /** One client frame. Returns an error code to send back, or null. Never throws. */
  async handle(taskId: string, frame: ChatClientFrame, bound: ChatSession, reply?: FrameContext["reply"]): Promise<ChatRefusal | null> {
    if (frame.type === "send" && frame.assistantOptions && !isConversationKey(taskId))
      return new ChatRefusal("invalid_frame","Assistant options belong to an assistant conversation.");
    if (frame.type === "send" && frame.creator) return new ChatRefusal("invalid_frame", "Skill creator options belong to the skill conversation.");
    this.lifecycle.continues.userActed(taskId, frame.type); // the user's send or stop takes a pending continue, refused or not
    const reg = this.entries.get(taskId);
    if (reg?.session !== bound || reg.discardOnExit) return staleRefusal(frame, reply); // a session the registry no longer holds creates nothing: the socket must reconnect
    const e = this.entry(taskId);
    // A 2.0 chat: what the operator sends goes to `sw message`, also while a step runs.
    if (frame.type === "send" && this.deps.swSend && isSwChatId(taskId)) {
      e.lastActivity = this.deps.now();
      e.holds = (e.holds ?? 0) + 1; // the chat stays while `sw` works
      return swSendRefusal(e.taskId, e.session, frame, { send: this.deps.swSend, imageOk: (p) => taskImageOk(this.deps, e.taskId, p) })
        .finally(() => { e.holds!--; this.dropIfIdle(e); });
    }
    // Unattended: nobody approves, changes mode or model, or writes into a running step through a page.
    if (e.step && frame.type === "stop" && this.deps.swSend && isSwChatId(taskId)) return new ChatRefusal("sw_refused", SW_STOP_RUN);
    if (e.step) return new ChatRefusal("turn_running", "A Shipwright step runs unattended here; nothing can be approved or changed until it ends.");
    if (isConversationKey(taskId)) {
      if (frame.type !== "permission" && frame.type !== "answer" && frame.type !== "plan") return handleManagedFrame(this.managed, e, frame);
      const refusal = await checkManagedDecision(this.deps,e,frame);
      if (refusal) return refusal;
    }
    e.lastActivity = this.deps.now();
    if (frame.type === "send") e.pendingSends = (e.pendingSends ?? 0) + 1; // until the message is in the session or the send failed
    const cold = e.proc === null || e.proc.hasExited;
    try {
      await handleClientFrame({
        session: e.session, reply,
        ensureProcess: () => this.ensureProcess(e),
        prepareText: (text) => this.deps.isCreatorTask?.(taskId) && e.freshSpawn && !e.session.hasUserMessage
          ? "/leadwright-skill-creator " + text : text,
        confirmed: () => this.lifecycle.sync(e),
        write: (line) => {
          if (e.managedWarm && frame.type==="plan" && frame.decision==="approve" && e.managedWarm.mode==="plan")
            e.managedWarm.planApproved=true;
          writeLine(e, line);
          if (!e.managedWarm) this.lifecycle.sync(e);
        }, // a written stop counts at once
        imageOk: (p) => taskImageOk(this.deps, taskId, p),
        end: () => this.endTask(taskId, "stopped"),
        hasProcess: () => e.proc !== null && !e.proc.hasExited,
      }, frame);
      if (cold && frame.type === "set_mode") this.lifecycle.chose(taskId, { mode: frame.mode });
      if (cold && frame.type === "set_model") this.lifecycle.chose(taskId, { model: frame.model });
      return null;
    } catch (err) {
      if (err instanceof ChatRefusal) {
        this.dropIfIdle(e);
        return err;
      }
      throw err;
    } finally {
      if (frame.type === "send") e.pendingSends = Math.max(0, (e.pendingSends ?? 1) - 1);
    }
  }

  /** The first message of a task started from the launch route (E-6): see chat-server-start.ts. */
  startFromServer(taskId: string, text: string | undefined): Promise<ServerStartResult> {
    if (isConversationKey(taskId)) return Promise.reject(new ChatRefusal("invalid_frame"));
    const e = this.entry(taskId);
    return runServerStart({
      sessionUuid: () => this.deps.getTask(taskId)?.sessionUuid,
      plan: async () => { await e.history.pending; return checkStart(this.deps, taskId, await this.ownExit.fingerprint(taskId)); },
      session: e.session,
      ending: () => e.discardOnExit || this.entries.get(taskId) !== e,
      hasProcess: () => e.proc !== null && !e.proc.hasExited,
      busy: () => (e.proc !== null && !e.proc.hasExited) || e.starting !== null,
      ensureProcess: () => { this.lifecycle.continues.userActed(taskId, "send"); return this.ensureProcess(e); }, // reached only when the start text is about to be sent
      freshSpawn: () => e.freshSpawn,
      write: (line) => writeLine(e, line),
      end: () => this.endTask(taskId, "stopped"),
      tidy: () => this.dropIfIdle(e),
    }, text);
  }

  /** One unattended Shipwright step in this task's session (turn-routes.ts). */
  runStep(taskId: string, request: TurnRequest, options?: TurnOptions): TurnHandle {
    return hostStep({ deps: this.deps, entry: (id) => this.entry(id), dropIfIdle: (e) => this.dropIfIdle(e), chosenModel: (id) => this.lifecycle.chosenModel(id) }, taskId, request, options);
  }
  async stepModelOf(taskId: string): Promise<string | undefined> { // a 2.0 step's: chosen in its chat, else the default
    return this.lifecycle.chosenModel(taskId) ?? (await this.deps.chatDefaults?.().catch(() => undefined))?.model;
  }

  /** Start without a message for Remote Control, on an explicit act or for the reconnect at start (chat-manager-remote.ts). */
  startForRemote(taskId: string, opts: { cause?: StartCause; refused?: (code: string) => void } = {}): Promise<boolean> { return startWithoutMessage(this.host, taskId, opts); }
  /** Switch-off: ends a process that only a start without a message made. */
  endRemoteOnlyStart(taskId: string): boolean { return endRemoteOnlyStart(this.host, taskId); }
  settingSavedForRemote(on: boolean): void { settingSavedForRemote(this.host, on); }
  /** Whether "Connect now" makes sense; creates no entry. */
  canConnect(taskId: string): Promise<boolean> { return canConnect(this.host, taskId); }

  /** Single-flight start: a second caller waits for the first (AC-2). `evict: false` never ends another chat for the place. */
  private async ensureProcess(e: Entry, opts: StartOpts = {}): Promise<void> {
    if (e.proc && !e.proc.hasExited && !e.proc.isHeld) return; // a child still in its handshake is not ready: wait for the start
    const joined = e.starting !== null;
    if (!e.starting) {
      // At the limit one resting chat ends or this start is refused; no await between that and the registration below (E-1).
      if (opts.evict === false) requireRoom(this.entries.values(), e.taskId, this.deps.maxProcesses);
      else makeRoom(this.entries.values(), e.taskId, this.deps.maxProcesses, (id) => this.endTask(id, "made_room"), (id) => this.remote.view(id).on);
      // Registered before `start` runs a single line, so isLive is already true (race window 1, E-6).
      e.cancelled = false;
      e.starting = Promise.resolve().then(() => runStart(this.host, e, opts)).finally(() => {
        e.starting = null;
        // The entry stayed registered while the start was awaiting; if the task was ended meanwhile it goes now.
        if (e.discardOnExit && !(e.proc && !e.proc.hasExited) && this.entries.get(e.taskId) === e) this.discard(e);
      });
    }
    try {
      await e.starting;
    } catch (err) {
      // A message that joined a start begun by Remote Control (needsConversation) is not refused for a missing conversation: it starts on its own terms, once.
      if (joined && !opts.needsConversation && err instanceof ChatRefusal && err.code === "no_conversation") return this.ensureProcess(e, opts);
      throw err;
    }
  }

  /** End the chat of a task: tell its clients why, kill the process tree (E-12). Safe when there is none. */
  endTask(taskId: string, reason: ChatEndReason): void {
    // A step belongs to the loop that asked for it: only the server's own end takes it (not the chat setting, idle or room).
    if (this.entries.get(taskId)?.step && reason !== "server_shutdown") return;
    this.hints.note(taskId, reason);
    if (reason !== "server_shutdown") this.lifecycle.forget(taskId, reason); // first, so the log gives the true reason
    this.remote.endTask(taskId, reason);
    const e = this.entries.get(taskId);
    if (!e) return;
    if (isConversationKey(taskId)) { e.cancelled = true; if (e.proc && !e.proc.hasExited) this.kill(e); return; }
    e.remoteStart = undefined;
    e.session.end(reason, endText(reason));
    this.lifecycle.ended(e, reason);
    e.discardOnExit = true;
    this.closeSockets(e); // clients reconnect for a fresh snapshot instead of staying on a dying session
    if (e.proc && !e.proc.hasExited) this.kill(e);
    else if (e.starting) e.cancelled = true; // the entry stays until the start has settled; no child is spawned
    else this.discard(e);
  }

  private kill(e: Entry): void { killEntry(e); }
  killAll(): void {
    this.lifecycle.close(); // the record stays: it is what ran when the server went away
    this.endAll("server_shutdown");
    this.reaper.stop();
  }

  /** E-11 (see chat-reaper.ts); public so tests and the timer drive one sweep. */
  sweepIdle(): Promise<void> { this.remote.sweep(); return this.reaper.sweep(); } // a Remote Control request that stays unanswered fails here too (R-5)

  /** Setting switched away from chat: every live chat ends (E-12). */
  endAll(reason: ChatEndReason): void {
    this.lifecycle.forgetResting(reason); this.remote.dropAll(); // resting chats have no entry here
    for (const id of Array.from(this.entries.keys())) {
      if (reason === "view_switched" && isConversationKey(id)) continue;
      this.endTask(id, reason);
    }
  }
}
