/*
 * chat-manager-step.ts — an unattended Shipwright step in the chat engine's session of a change (FR-01.86).
 * While it runs the entry carries the step: the manager refuses every frame of an attached page and ends it only
 * with the server itself.
 */
import { mkdirSync } from "node:fs";
import type { ChatDeps } from "./chat-deps.js";
import { claudeDriver } from "./chat-driver-claude.js";
import { isLiveEntry, type Entry } from "./chat-manager-entry.js";
import { ChatRefusal } from "./chat-types.js";
import { runTurn, type TurnHandle, type TurnOptions } from "./turn-runner.js";
import type { TurnRequest } from "./turn-wire.js";

export interface StepHost {
  deps: Pick<ChatDeps, "spawn" | "resolveCli" | "swPastesDir">;
  entry(taskId: string): Entry;
  dropIfIdle(e: Entry): void;
  chosenModel(taskId: string): string | null | undefined;
}

export function hostStep(host: StepHost, taskId: string, request: TurnRequest, options: TurnOptions = {}): TurnHandle {
  const e = host.entry(taskId);
  if (e.step || isLiveEntry(e)) throw new ChatRefusal("turn_running", "this change already has a running client");
  const cli = options.cli ?? claudeDriver.program(host.deps as ChatDeps).cli;
  if (e.session.isEnded) e.session.revive("idle");
  e.session.emitStatus();
  // The pictures of the chat lie outside the working copy; the step may read them, as a chat may.
  const pictures = host.deps.swPastesDir?.(taskId);
  if (pictures) mkdirSync(pictures, { recursive: true });
  const handle = runTurn(request, { spawn: host.deps.spawn, ...options, cli, session: e.session, ...(pictures ? { addDirs: [pictures] } : {}), onProcess: (proc) => { e.proc = proc; } });
  e.step = handle;
  void handle.done.then((outcome) => {
    // A client that could not be ended must not block the change for good: the outcome has said so.
    if (outcome.mayStillRun) e.proc = null;
  }).finally(() => {
    e.step = undefined;
    // With a page attached the chat stays usable between steps; without one the entry goes and is read again.
    if (e.session.listenerCount > 0) {
      e.session.revive("idle");
      // Between steps the chat shows what the next one will run, not what the last one ran.
      e.session.storeStartValue("model", host.chosenModel(taskId) ?? null);
    }
    host.dropIfIdle(e);
  });
  return handle;
}
