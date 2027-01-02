/*
 * chat-sw-stop.ts — the Stop of a 2.0 chat while an author step runs (FR-01.86). The order is fixed: `sw stop` is
 * requested and accepted first, then the step's client is ended. The core records an interrupted step only for a
 * stop it already holds (core FR-01.11/AC374), so a step ended first would count as a failed attempt. The outcome
 * then goes back the way every step's does (turn-routes.ts): `may_still_run` only where the process is not
 * confirmed ended (turn-runner.ts).
 *
 * Where nothing can be stopped at once (core/sw-stop-now.ts) the chat answers as it did before.
 */
import { getSharedSwChangeReader, type SwChangeDetail } from "../core/sw-change-reader.js";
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
  /** The change as a page holds it now; no `sw` call. */
  held?: (projectPath: string, changeId: string) => SwChangeDetail | null;
}): SwChatStop {
  const turns = deps.turns ?? sharedSwRunningTurns;
  const held = deps.held ?? ((projectPath: string, changeId: string) => getSharedSwChangeReader().peek(projectPath, changeId));
  /** One request at a time per chat: a second press joins it. */
  const pending = new Map<string, Promise<ChatRefusal | null>>();

  const stop = async (taskId: string, step: TurnHandle): Promise<ChatRefusal | null> => {
    const [, projectId, changeId] = /^sw:([^:]+):(.+)$/.exec(taskId) ?? [];
    const found = projectId ? deps.getProjectById(projectId) : undefined;
    const turn = turns.get(taskId);
    // Without a core known to take it, the answer is the one of before, at once.
    if (!changeId || !found?.path || !isSwProject(found) || !turn?.canStopNow()) return new ChatRefusal("sw_refused", SW_STOP_RUN);
    const project = found as Project & { path: string };
    const key = swBusyKey(project.path, changeId);
    if (swBusy.has(key)) return new ChatRefusal("sw_refused", "This change is already being continued or stopped. Try again in a moment.");
    swBusy.add(key);
    try {
      // A turn runs one step: where the held change already names it, nothing is read before the stop.
      const seen = held(project.path, changeId);
      const change = seen && swStopKind(seen, turn) ? seen : await deps.flow.readChange(project.path, changeId);
      const kind = swStopKind(change, turn);
      if (!kind) return new ChatRefusal("sw_refused", SW_STOP_RUN);
      // Called only once the loop holds the stop; ends only the step that was judged.
      const end = (): boolean => turns.get(taskId) === turn && step.interrupt(SW_STOP_REASON);
      const done = await deps.flow.requestStop(project, change, kind === "now" ? { endStep: { says: SW_STOPPING_NOW, end } } : { says: SW_STOPPING_AFTER });
      if (done.error) return new ChatRefusal("sw_refused", done.error);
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
