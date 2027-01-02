/*
 * sw-stop-now.ts — whether the Stop of a 2.0 chat can end the running author step at once (FR-01.86, core
 * FR-01.11/AC374). Only with a core that lists the capability: it records the operator's stop and the step it
 * interrupted when a stop was requested and the step's client then ends before it completes. The step `sync` is
 * excluded by the core: its stop takes effect after the step. Which step runs is read from the change's own
 * records (`runner-started` of this turn), never from a sentence.
 */
import type { SwChangeDetail } from "./sw-change-reader.js";

/** "now": the step is ended at once. "after-step": the core finishes this step first. */
export type SwStopKind = "now" | "after-step";

export interface SwRunningTurn {
  /** When the server took the step's request, before the core records that it started. */
  startedAt: number;
  /** Whether the core in the change's working copy takes an interrupted step; false until that is read. */
  canStopNow: boolean;
  /** Resolves with that once it is read. */
  capable: Promise<boolean>;
}

export interface SwRunningTurns {
  /** A step of this chat started; call the returned function when it ended. */
  begin(taskId: string, capable: Promise<boolean> | undefined): () => void;
  get(taskId: string): SwRunningTurn | undefined;
}

export function createSwRunningTurns(now: () => number = Date.now): SwRunningTurns {
  const turns = new Map<string, SwRunningTurn>();
  return {
    begin(taskId, capable) {
      const turn: SwRunningTurn = { startedAt: now(), canStopNow: false, capable: (capable ?? Promise.resolve(false)).catch(() => false) };
      turns.set(taskId, turn);
      void turn.capable.then((can) => { turn.canStopNow = can; });
      return () => { if (turns.get(taskId) === turn) turns.delete(taskId); };
    },
    get: (taskId) => turns.get(taskId),
  };
}

export const sharedSwRunningTurns = createSwRunningTurns();

/** The step the running turn works on; null until the change's records name it. */
function runningStep(change: SwChangeDetail, turn: SwRunningTurn): string | null {
  const last = (change.steps ?? []).filter((s) => s.result === "runner-started").at(-1);
  // Record times carry whole seconds.
  return last?.step && Date.parse(last.time ?? "") >= turn.startedAt - 1000 ? last.step : null;
}

/**
 * What Stop does for the running step; null: nothing new (no step runs here, an older core, or the step is not
 * known yet), and the chat behaves as before.
 */
export function swStopKind(change: SwChangeDetail | null | undefined, turn: SwRunningTurn | undefined): SwStopKind | null {
  if (!change || !turn?.canStopNow || change.run_active !== true) return null;
  const step = runningStep(change, turn);
  return step === null ? null : step === "sync" ? "after-step" : "now";
}
