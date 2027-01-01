/*
 * chat-manager-launch.ts — the synchronous tail of a chat start: the last checks right before the spawn, then the spawn itself
 * (FR-01.86, E-6). Split out of chat-manager.ts so that file stays under the size limit; nothing here awaits.
 */
import { mkdirSync } from "node:fs";

import type { StartPlan } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import { driverFor } from "./chat-drivers.js";
import { planOf, type ChatLaunchInput } from "./chat-driver.js";
import type { EndedHints } from "./chat-ended-hint.js";
import { settleHandshake } from "./chat-handshake.js";
import { survivesSpawn } from "./chat-known-models.js";
import type { Entry } from "./chat-manager-entry.js";
import { ChatProcess } from "./chat-process.js";
import type { ChatRemote } from "./chat-remote.js";
import { ChatRefusal, type ChatMode } from "./chat-types.js";
import { isHandingOver } from "./handover-set.js";

export interface LaunchPorts {
  deps: ChatDeps;
  remote: ChatRemote;
  hints: EndedHints;
  onLine(e: Entry, line: string): void;
  onOversize(e: Entry, bytes: number): void;
  onExit(e: Entry, info: { code: number | null; signal: NodeJS.Signals | null; stderrTail: string }): void;
  onFault(e: Entry, err: Error): void;
  /** The child exists: called right after the spawn. */
  started(e: Entry, spawned: { mode: ChatMode; model: string | null }): void;
  kill(e: Entry): void;
}

/** Re-check the cancel flag, the task and the pty state right before the spawn (E-6), then spawn. */
export function launchChild(p: LaunchPorts, e: Entry, plan: StartPlan): void | Promise<void> {
  const { deps } = p;
  const { pty } = deps;
  if (e.cancelled) throw new ChatRefusal("start_cancelled", "the chat was ended while it was starting");
  if (isHandingOver(e.taskId)) throw new ChatRefusal("view_switching", "this task is being switched between chat and terminal"); // a handover began after checkStart
  const current = deps.getTask(e.taskId);
  if (!current) throw new ChatRefusal("task_not_found");
  if (current.state === "done") throw new ChatRefusal("task_done", "a closed task has no chat; reopen it first");
  if (pty.has(e.taskId) || pty.stoppingSince(e.taskId) !== null) throw new ChatRefusal("terminal_session_running");
  // The program was chosen from the row, the arguments come from the session's driver: they are one client or nothing starts.
  if ([plan.task, current].some((t) => driverFor(t).client !== e.session.driver.client)) throw new ChatRefusal("session_ended", "this task now runs another client; send the message again");
  let proc: ChatProcess;
  let spawned: { mode: ChatMode; model: string | null };
  let input: ChatLaunchInput;
  try {
    const { dir, central } = deps.pastesDir(plan.task);
    if (central) mkdirSync(dir, { recursive: true });
    if (e.session.meta().model !== null && !survivesSpawn(e.session.meta().model!, e.session.st.models)) e.session.dropModel(); // O-6: a model the CLI no longer lists starts as the default, the message is not refused
    e.session.noteStart();
    const meta = e.session.meta();
    spawned = { mode: (meta.mode ?? plan.defaultMode ?? "default") as ChatMode, model: meta.model ?? plan.defaultModel ?? null }; // "Default" is the WebUI's default (chat-defaults.ts)
    input = { task: plan.task, sessionExists: plan.sessionExists, ...spawned, extraAddDirs: central ? [dir] : [] };
    const argv = [...plan.cli.prefix, ...e.session.driver.launchArgs(input)];
    proc = new ChatProcess(deps.spawn, plan.cli.file, argv, { cwd: plan.cwd, env: { ...deps.env(), ...e.session.driver.launchEnv?.(plan.task) } }, {
      onLine: (line) => { if (e.proc === proc) p.onLine(e, line); },
      onOversize: (bytes) => { if (e.proc === proc) p.onOversize(e, bytes); },
      onExit: (info) => p.onExit(e, info),
      onFault: (err) => p.onFault(e, err),
    });
  } catch (err) {
    throw new ChatRefusal("spawn_failed", String((err as Error).message ?? err).slice(0, 200));
  }
  e.proc = proc;
  e.reports = true;
  e.session.bindTools(false, line => proc.write(line));
  p.started(e, spawned);
  p.hints.forget(e.taskId);
  const opened = e.session.driver.open(e.session, (l) => (proc.isHeld ? proc.writeThrough(l) : proc.write(l)), input);
  if (opened) proc.hold(); // until the client is ready, only its handshake is written
  e.session.handshaking = () => proc.isHeld;
  if (e.session.driver.capabilities.remoteControl) p.remote.attach(e.taskId, (l) => proc.write(l)); // an effective wish switches Remote Control on right after the spawn (R-3)
  e.freshSpawn = planOf(plan.task, plan.sessionExists) === "fresh"; // a fork resumes the parent's history: no start text goes in
  e.kills = 0; // the cap is per child
  e.killNoticed = false;
  return opened ? settleHandshake(p, e, proc, opened) : undefined;
}
