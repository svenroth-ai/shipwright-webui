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
import { assertNotClear } from "./chat-clear-check.js";
import { retireChangedProcess, spawnManagedTurn } from "./managed-chat-turn.js";
import { isConversationKey, type ConversationResult } from "./assistant-conversation.js";
import { checkStart, realCwdOf, type StartPlan } from "./chat-checks.js";
import { endText } from "./chat-end-text.js";
import { CommandMemory } from "./chat-command-memory.js";
import { taskImageOk } from "./chat-image-check.js";
import { EndedHints } from "./chat-ended-hint.js";
import { childCallbacks, type ChildCallbacks } from "./chat-manager-child.js";
import { ChatLifecycle, type StartCause } from "./chat-lifecycle.js";
import { isLiveEntry, newEntry, staleRefusal, writeLine, type Entry } from "./chat-manager-entry.js";
import { connectBlocker, finishStart } from "./chat-manager-start.js";
import { launchChild } from "./chat-manager-launch.js";
import { startForRemote, startedOnlyForRemote } from "./chat-remote-start.js";
import { ChatRemote } from "./chat-remote.js";
import { OwnExitLedger } from "./chat-own-exit.js";
import type { ChatDeps } from "./chat-deps.js";
import { IdleReaper, killEntry } from "./chat-reaper.js";
import { makeRoom, requireRoom } from "./chat-room.js";
import { takenReasonOf } from "./chat-facts.js";
import { ChatSession, type FrameListener } from "./chat-session.js";
import { settingAllowsChat, taskViewOf } from "./task-view.js";
import { ChatRefusal, type ChatEndReason, type ChatClientFrame } from "./chat-types.js";
import { handleClientFrame, type FrameContext } from "./chat-frames.js";
import { runServerStart, type ServerStartResult } from "./chat-server-start.js";

interface StartOpts { evict?: boolean; needsConversation?: boolean; cause?: StartCause; continuation?: boolean }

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

  constructor(private readonly deps: ChatDeps) {
    this.remote = new ChatRemote(() => deps.now());
    this.lifecycle = new ChatLifecycle((id) => this.remote.wishOf(id), () => this.remote.choices());
    this.remote.onWishChange = () => this.lifecycle.wishesChanged();
    this.ownExit = new OwnExitLedger(deps);
    this.child = childCallbacks({ now: () => deps.now(), remote: this.remote, lifecycle: this.lifecycle, recordExit: (id) => this.ownExit.record(id), kill: (e) => this.kill(e), discard: (e) => this.discard(e) });
    this.reaper = new IdleReaper(() => this.entries.values(), () => deps.now(), deps.idleMs, killEntry, (id, reason) => this.endTask(id, reason), (id) => isConversationKey(id) ? Promise.resolve(null) : takenReasonOf(deps, id));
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
      if (prefs && !isLiveEntry(e) && !e.session.isEnded) {
        const meta=e.session.meta();
        if (!meta.mode) e.session.storeStartValue("mode",prefs.mode);
        if (!meta.model && !e.session.hasModelSelection && prefs.model) e.session.storeStartValue("model",prefs.model);
        if (prefs.unavailable && !e.session.getItem("chat-default-unavailable"))
          e.session.add({kind:"notice",id:"chat-default-unavailable",level:"warn",text:"A configured chat default is unavailable. Check the model and mode before sending."});
      }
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
    if (isConversationKey(taskId)) {
      if (frame.type !== "permission" && frame.type !== "answer" && frame.type !== "plan") return this.handleManaged(e,frame);
      const proc = e.proc;
      if (!proc || !e.managedWarm?.native || e.managedWarm.available) return new ChatRefusal("invalid_frame");
      const deny = frame.type !== "answer" && frame.decision === "deny";
      if (!deny && !await this.deps.assistantConversations?.currentAuthorization(taskId).catch(() => false))
        return new ChatRefusal("session_ended","Access changed. Stop the turn and review the conversation.");
      if (e.proc !== proc || proc.hasExited || e.cancelled || e.managedWarm.available) return new ChatRefusal("session_ended");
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

  private async handleManaged(e: Entry, frame: ChatClientFrame): Promise<ChatRefusal | null> {
    const runtime = this.deps.assistantConversations;
    if (!runtime?.has(e.taskId)) return new ChatRefusal("session_ended", "Reconnect to the saved conversation.");
    if (frame.type === "stop" || frame.type === "end") {
      e.cancelled = true;
      if (e.proc && !e.proc.hasExited) this.kill(e);
      return null;
    }
    if (frame.type !== "send" || !frame.clientId || frame.creator) return new ChatRefusal("invalid_frame", "This assistant conversation accepts only messages, tool decisions and Stop.");
    const text=frame.text.trim() || (frame.images?.length ? "[Image]" : "");
    if (e.session.hasAccepted(frame.clientId)) return runtime.matches(e.taskId,frame.clientId,text,frame.images) ? null : new ChatRefusal("invalid_frame","This message ID was already used for different text.");
    if (e.managedSettling || e.starting || e.proc && !e.proc.hasExited && !e.managedWarm?.available) return new ChatRefusal("turn_running", "Wait for the current turn to finish.");
    try { assertNotClear(frame.text,e.session.cmds.clearNames); requireRoom(this.entries.values(), e.taskId, this.deps.maxProcesses); } catch (error) { return error instanceof ChatRefusal ? error : new ChatRefusal("too_many_chats"); }
    e.cancelled = false;
    e.kills = 0;
    e.killNoticed = false;
    e.lastActivity = this.deps.now();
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
          spawnManagedTurn({deps:this.deps,runtime,settled:(entry,result,warning) => this.settleManaged(entry,result,warning)},e,policy,text,frame.clientId!);
        }
        this.reaper.ensure();
      } catch (error) {
        this.settleManaged(e,{status:"interrupted",reply:"",costUsd:null});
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

  private settleManaged(e: Entry, result: ConversationResult, warning?:string): void {
    if (e.managedSettling) return;
    const runtime = this.deps.assistantConversations!;
    e.managedSettling = runtime.settle(e.taskId,result).then(saved => {
      if (saved) { const history=runtime.history(e.taskId); e.session.replaceTranscript(history.items,history.older); }
      if (warning) e.session.add({kind:"notice",id:`choice-${Date.now()}`,text:warning,level:"warn"});
      if (!saved) { if(e.managedWarm && e.proc && !e.proc.hasExited) this.kill(e); e.session.add({kind:"notice",id:`settlement-${Date.now()}`,text:"The turn ended but its receipt could not be verified. Check the saved conversation before continuing.",level:"warn"}); }
      if (e.session.isEnded) e.session.revive("idle"); else e.session.setStatus("idle");
    }).catch(() => {
      if(e.managedWarm && e.proc && !e.proc.hasExited) this.kill(e);
      e.session.add({kind:"notice",id:`settlement-${Date.now()}`,text:"The turn receipt could not be verified. Check the saved conversation before continuing.",level:"warn"});
      if (!e.session.isEnded) e.session.setStatus("idle");
    }).finally(() => {
      e.managedSettling = undefined;
      if ((e.discardOnExit || e.session.listenerCount === 0) && (!e.proc || e.proc.hasExited)) this.discard(e);
    });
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

  /** Start without a message for Remote Control, on an explicit act or for the reconnect at start: never ends another chat, needs an earlier conversation (chat-remote-start.ts). */
  async startForRemote(taskId: string, opts: { cause?: StartCause; refused?: (code: string) => void } = {}): Promise<boolean> {
    if (isConversationKey(taskId) || this.deps.isCreatorTask?.(taskId)) return false;
    const e = this.entry(taskId);
    if (!this.isLive(taskId)) { // checked before anything is registered (start() checks again)
      e.holds = (e.holds ?? 0) + 1; // a page that leaves meanwhile must not drop the entry the child will hang on
      const found = await this.lifecycle.continues.check(this.deps, taskId, opts.cause).then((held) => held ?? connectBlocker(this.deps, this.ownExit, taskId)).finally(() => { e.holds!--; });
      // After the await: the chat may have been ended (a stop, a closed task), and the wish must still stand: a switch-off during it spawns nothing.
      const ended = e.discardOnExit || this.entries.get(taskId) !== e || (opts.cause === "restart" && this.lifecycle.skipsReconnect(taskId));
      const blocker = ended ? "start_cancelled" : (found ?? (this.remote.view(taskId).on || this.lifecycle.continues.has(taskId) ? null : "remote_off"));
      if (blocker !== null) { this.lifecycle.continues.refused(taskId, blocker); opts.refused?.(blocker); this.dropIfIdle(e); return false; }
    }
    const started = await startForRemote({ entry: e, ensure: () => this.ensureProcess(e, { evict: false, needsConversation: true, cause: opts.cause ?? "remote", continuation: true }), tidy: () => this.dropIfIdle(e), refused: (code) => { this.lifecycle.continues.refused(taskId, code); opts.refused?.(code); } });
    if (started && opts.cause === "restart") e.lastActivity = this.deps.now(); // the idle clock starts when the chat came back (R-4)
    return started;
  }

  /** Switch-off: end a process only a start without a message made (no user message, no send waiting); a chat in use is left alone. */
  endRemoteOnlyStart(taskId: string): boolean {
    const e = this.entries.get(taskId);
    if (!e || this.lifecycle.continues.has(taskId) || !startedOnlyForRemote(e) || !(e.starting || (e.proc && !e.proc.hasExited))) return false;
    this.endTask(taskId, "stopped");
    return true;
  }

  /** The setting was saved: switched off, a chat that follows it (no own choice of on) loses a process only a start without a message made. */
  settingSavedForRemote(on: boolean): void {
    const keep = new Set(Array.from(this.entries.keys()).filter((id) => { const v = this.remote.view(id); return v.own && v.on; }));
    const creatorIds = new Set(Array.from(this.entries.keys()).filter(id => this.deps.isCreatorTask?.(id)));
    this.remote.settingSaved(on, creatorIds);
    if (!on) for (const id of Array.from(this.entries.keys())) if (!keep.has(id)) this.endRemoteOnlyStart(id);
  }

  /** Whether "Connect now" makes sense: no process, none starting, and an earlier conversation exists. Creates no entry. */
  async canConnect(taskId: string): Promise<boolean> {
    return !isConversationKey(taskId) && !this.deps.isCreatorTask?.(taskId) && !this.isLive(taskId) && (await connectBlocker(this.deps, this.ownExit, taskId)) === null;
  }

  /** Single-flight start: a second caller waits for the first (AC-2). `evict: false` never ends another chat for the place. */
  private async ensureProcess(e: Entry, opts: StartOpts = {}): Promise<void> {
    if (e.proc && !e.proc.hasExited) return;
    const joined = e.starting !== null;
    if (!e.starting) {
      // At the limit one resting chat ends or this start is refused; no await between that and the registration below (E-1).
      if (opts.evict === false) requireRoom(this.entries.values(), e.taskId, this.deps.maxProcesses);
      else makeRoom(this.entries.values(), e.taskId, this.deps.maxProcesses, (id) => this.endTask(id, "made_room"), (id) => this.remote.view(id).on);
      // Registered before `start` runs a single line, so isLive is already true (race window 1, E-6).
      e.cancelled = false;
      e.starting = Promise.resolve().then(() => this.start(e, opts)).finally(() => {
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

  private async start(e: Entry, opts: StartOpts = {}): Promise<void> {
    const wasEnded = e.session.isEnded;
    const creator = this.deps.isCreatorTask?.(e.taskId) === true;
    const priorReason = e.session.meta().endedReason;
    let plan: StartPlan;
    try {
      // From here to the first init the chat is `starting`, so stop / end cover a resume too: exactly ONE status frame
      // (an ended session leaves `ended` straight into `starting`; any other goes `idle` -> `starting`).
      if (wasEnded) e.session.revive("starting");
      else e.session.setStatus("starting");
      await e.history.pending; // the session file is only read, and the read is over before a child exists (AC-6)
      plan = await checkStart(this.deps, e.taskId, await this.ownExit.fingerprint(e.taskId));
      if (opts.needsConversation && !plan.sessionExists) throw new ChatRefusal("no_conversation", "there is no earlier conversation to resume");
      await this.lifecycle.continues.prepare(this.deps, e, opts);
      // The setting is read once more directly before the spawn (AC-13).
      const setting = creator ? "chat" : await this.deps.taskView().catch(() => undefined);
      if (!settingAllowsChat(setting)) throw new ChatRefusal("chat_disabled", "chat is switched off in the settings");
      if (taskViewOf(setting, this.deps.getTask(e.taskId)) !== "chat") throw new ChatRefusal("task_view_terminal", "this task is switched to the terminal");
      if (creator) {
        const current = this.deps.getTask(e.taskId);
        if (!current || !this.deps.isCreatorTask?.(e.taskId) || realCwdOf(current) !== plan.cwd || !this.deps.folderTrust(plan.cwd).trusted)
          throw new ChatRefusal("folder_not_trusted", "The authoring working folder changed or is no longer trusted.");
        this.remote.set(e.taskId, false);
      }
      launchChild({ deps: this.deps, remote: this.remote, hints: this.hints, ...this.child, started: (x, spawned) => this.lifecycle.started(x, opts.cause ?? "message", spawned) }, e, plan);
      this.lifecycle.continues.send(e, opts); // no await since the spawn: no message of the user is ahead
    } catch (err) {
      if (!e.proc || e.proc.hasExited) {
        if (wasEnded) e.session.end(priorReason ?? "process_ended");
        else e.session.setStatus("idle");
      }
      throw err;
    }
    await finishStart(e, plan, { markLaunched: (id) => this.deps.markLaunched(id), ensureReaper: () => this.reaper.ensure(), kill: (x) => this.kill(x) });
  }

  /** End the chat of a task: tell its clients why, kill the process tree (E-12). Safe when there is none. */
  endTask(taskId: string, reason: ChatEndReason): void {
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
