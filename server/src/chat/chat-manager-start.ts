/*
 * chat-manager-start.ts — one start of a chat, from the checks to the live child (FR-01.86). Split out of chat-manager.ts.
 *
 * Anything that goes wrong now must not leave a live child behind a session that says "starting": a failed launch mark
 * is a warning, every other failure kills the child and ends the session.
 */
import { checkStart, realCwdOf, type StartPlan } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import type { EndedHints } from "./chat-ended-hint.js";
import type { ChatLifecycle, StartCause } from "./chat-lifecycle.js";
import type { ChildCallbacks } from "./chat-manager-child.js";
import type { Entry } from "./chat-manager-entry.js";
import { launchChild } from "./chat-manager-launch.js";
import type { OwnExitLedger } from "./chat-own-exit.js";
import type { ChatRemote } from "./chat-remote.js";
import { settingAllowsChat, taskViewOf } from "./task-view.js";
import { ChatRefusal } from "./chat-types.js";

/** Why a chat with no process cannot be started without a message (a refusal code), or null. Creates nothing. */
export async function connectBlocker(deps: ChatDeps, ownExit: OwnExitLedger, taskId: string): Promise<string | null> {
  try {
    return (await checkStart(deps, taskId, await ownExit.fingerprint(taskId))).sessionExists ? null : "no_conversation";
  } catch (err) {
    return err instanceof ChatRefusal ? err.code : "error";
  }
}

export interface FinishStartPorts {
  /** `running`: set for a client without a transcript file (Codex): whether a turn runs. */
  markLaunched(taskId: string, opts?: { running?: boolean }): Promise<void>;
  /** Make sure the idle sweep runs. */
  ensureReaper(): void;
  kill(e: Entry): void;
}

export async function finishStart(e: Entry, plan: StartPlan, ports: FinishStartPorts): Promise<void> {
  try {
    try {
      await ports.markLaunched(e.taskId, e.session.driver.client === "codex" ? { running: e.session.isRunning } : {});
    } catch (err) {
      e.session.addNotice(`The task could not be marked as launched (${String((err as Error).message ?? err).slice(0, 120)}); the chat continues.`, "warn");
    }
    if (plan.unverifiedCli) e.session.addNotice(`${e.session.driver.client === "codex" ? "Codex" : "Claude Code"} ${plan.unverifiedCli} has not been verified for chat; some things may not work.`, "warn");
    ports.ensureReaper();
  } catch (err) {
    e.session.end("spawn_failed", "The chat could not finish starting.");
    ports.kill(e);
    throw new ChatRefusal("spawn_failed", String((err as Error).message ?? err).slice(0, 200));
  }
}

export interface StartOpts { evict?: boolean; needsConversation?: boolean; cause?: StartCause; continuation?: boolean }

/** What the manager lends a start. */
export interface StartHost {
  deps: ChatDeps;
  remote: ChatRemote;
  hints: EndedHints;
  lifecycle: ChatLifecycle;
  ownExit: OwnExitLedger;
  child: ChildCallbacks;
  ensureReaper(): void;
  kill(e: Entry): void;
}

export async function runStart(host: StartHost, e: Entry, opts: StartOpts = {}): Promise<void> {
  const wasEnded = e.session.isEnded;
  const creator = host.deps.isCreatorTask?.(e.taskId) === true;
  const priorReason = e.session.meta().endedReason;
  let plan: StartPlan;
  if (!e.proc || e.proc.hasExited) e.reports = false; // a refused start must not rest a task a terminal runs
  try {
    // From here to the first init the chat is `starting`, so stop / end cover a resume too: exactly ONE status frame
    // (an ended session leaves `ended` straight into `starting`; any other goes `idle` -> `starting`).
    if (wasEnded) e.session.revive("starting");
    else e.session.setStatus("starting");
    await e.history.pending; // the session file is only read, and the read is over before a child exists (AC-6)
    plan = await checkStart(host.deps, e.taskId, await host.ownExit.fingerprint(e.taskId));
    if (opts.needsConversation && !plan.sessionExists) throw new ChatRefusal("no_conversation", "there is no earlier conversation to resume");
    await host.lifecycle.continues.prepare(host.deps, e, opts);
    // The setting is read once more directly before the spawn (AC-13).
    const setting = creator ? "chat" : await host.deps.taskView().catch(() => undefined);
    if (!settingAllowsChat(setting)) throw new ChatRefusal("chat_disabled", "chat is switched off in the settings");
    if (taskViewOf(setting, host.deps.getTask(e.taskId)) !== "chat") throw new ChatRefusal("task_view_terminal", "this task is switched to the terminal");
    if (creator) {
      const current = host.deps.getTask(e.taskId);
      if (!current || !host.deps.isCreatorTask?.(e.taskId) || realCwdOf(current) !== plan.cwd || !host.deps.folderTrust(plan.cwd).trusted)
        throw new ChatRefusal("folder_not_trusted", "The authoring working folder changed or is no longer trusted.");
      host.remote.set(e.taskId, false);
    }
    const opened = launchChild({ deps: host.deps, remote: host.remote, hints: host.hints, ...host.child, started: (x, spawned) => host.lifecycle.started(x, opts.cause ?? "message", spawned), kill: (x) => host.kill(x) }, e, plan);
    if (opened) { // only a client with a handshake returns a promise; the continue waits for it
      host.ensureReaper(); // one that never settles is still ended once nobody watches it
      await opened;
    }
    host.lifecycle.continues.send(e, opts); // without a handshake, no await since the spawn: no message of the user is ahead
  } catch (err) {
    if (!e.proc || e.proc.hasExited) {
      if (wasEnded) e.session.end(priorReason ?? "process_ended");
      else e.session.setStatus("idle");
    }
    throw err;
  }
  await finishStart(e, plan, { markLaunched: (id, o) => host.deps.markLaunched(id, o), ensureReaper: () => host.ensureReaper(), kill: (x) => host.kill(x) });
}
