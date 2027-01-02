/*
 * chat-sw-stop.ts — the Stop of a 2.0 chat while an author step runs (FR-01.86). The order is fixed: `sw stop` is
 * requested and accepted first, then the step's client is ended. The core records an interrupted step only for a
 * stop it already holds (core FR-01.11/AC374), so a step ended first would count as a failed attempt. The outcome
 * then goes back the way every step's does (turn-routes.ts): `may_still_run` only where the process is not
 * confirmed ended (turn-runner.ts).
 *
 * Where nothing can be stopped at once (core/sw-stop-now.ts) the chat answers as it did before.
 */
import { getSharedSwChangeReader } from "../core/sw-change-reader.js";
import { isSwProject } from "../core/sw-board.js";
import { swBusy, swBusyKey } from "../core/sw-busy.js";
import { sharedSwRunningTurns, swStopKind, type SwRunningTurns } from "../core/sw-stop-now.js";
import type { createSwContinue } from "../external/sw-start/continue-change.js";
import { SW_STOP_RUN } from "./chat-sw.js";
import { ChatRefusal } from "./chat-types.js";
import type { TurnHandle } from "./turn-runner.js";

export const SW_STOP_REASON = "stopped by the operator";
export const SW_STOPPING_NOW = "The running step is being stopped.";
export const SW_STOPPING_AFTER = "This step is finished first; the run stops after it.";

/** Resolves with the refusal the chat shows, or null once the stop is requested. */
export type SwChatStop = (taskId: string, step: TurnHandle) => Promise<ChatRefusal | null>;

type Flow = Pick<ReturnType<typeof createSwContinue>, "readChange" | "requestStop">;
type Project = Parameters<typeof isSwProject>[0] & { id: string; path?: string };

export function createSwChatStop(deps: {
  getProjectById: (id: string) => Project | undefined;
  flow: Flow;
  turns?: SwRunningTurns;
}): SwChatStop {
  const turns = deps.turns ?? sharedSwRunningTurns;
  /** One request at a time per chat: a second press joins it. */
  const pending = new Map<string, Promise<ChatRefusal | null>>();

  const stop = async (taskId: string, step: TurnHandle): Promise<ChatRefusal | null> => {
    const [, projectId, changeId] = /^sw:([^:]+):(.+)$/.exec(taskId) ?? [];
    const found = projectId ? deps.getProjectById(projectId) : undefined;
    const turn = turns.get(taskId);
    // Without a core that takes it there is nothing to read: as before.
    // A press in the step's first seconds waits for the core's answer rather than giving the wrong one.
    if (!changeId || !found?.path || !isSwProject(found) || !turn || !(await turn.capable)) return new ChatRefusal("sw_refused", SW_STOP_RUN);
    const project = found as Project & { path: string };
    const key = swBusyKey(project.path, changeId);
    if (swBusy.has(key)) return new ChatRefusal("sw_refused", "This change is already being continued or stopped. Try again in a moment.");
    swBusy.add(key);
    try {
      const change = await deps.flow.readChange(project.path, changeId);
      const kind = swStopKind(change, turn);
      if (!kind) return new ChatRefusal("sw_refused", SW_STOP_RUN);
      const endsStep = kind === "now";
      const done = await deps.flow.requestStop(project, change, { says: endsStep ? SW_STOPPING_NOW : SW_STOPPING_AFTER, endsStep });
      if (done.error) return new ChatRefusal("sw_refused", done.error);
      // Only a stop the loop holds may be followed by the end of the step, and only of the step that was judged.
      if (done.requested && endsStep && turns.get(taskId) === turn) step.interrupt(SW_STOP_REASON);
      // A page open on the change reads it again at once.
      getSharedSwChangeReader().expire(project.path, changeId);
      return null;
    } catch (err) {
      return new ChatRefusal("sw_refused", err instanceof Error ? err.message : String(err));
    } finally {
      swBusy.delete(key);
    }
  };

  return (taskId, step) => {
    const running = pending.get(taskId);
    if (running) return running;
    const request = stop(taskId, step).finally(() => pending.delete(taskId));
    pending.set(taskId, request);
    return request;
  };
}
