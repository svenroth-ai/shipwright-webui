/*
 * LaunchCoordinatorContext — auto-launch flow coordination (ADR-068-A1).
 *
 * Replaces the `window.dispatchEvent("webui:launch-copied")` pattern from
 * ADR-067. The context is scoped to TaskDetailPage and provides three
 * operations:
 *
 *   - dispatchAutoLaunch(commands, resume)   →  monotonic launchToken
 *   - consumeLaunch(token)                   →  EmbeddedTerminal calls
 *                                              this after sending bytes
 *   - cancelLaunch(reason)                   →  deterministic paths:
 *                                              role-not-writer, page-unmount,
 *                                              task-change, 30s timeout
 *
 * The pendingLaunch state carries the three-shell-form copy commands +
 * resume flag; EmbeddedTerminal picks the shellKind matching the WS
 * ready handshake. CTA components disable while
 * `pendingLaunch !== null` (rapid-click queue depth = 1).
 *
 * For consumers OUTSIDE a TaskDetailPage tree (TaskBoardPage, tests
 * without a provider), the default no-op implementation lets components
 * call coord methods safely without crashing.
 */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from "react";

export interface CopyCommandForms {
  powershell: string;
  cmd: string;
  posix: string;
}

export interface PendingLaunch {
  /** Monotonic, increments on every dispatchAutoLaunch — dedup mark. */
  launchToken: number;
  commands: CopyCommandForms;
  resume: boolean;
  /** Wall-clock ms when the pending entry expires (default 30s from dispatch). */
  expiresAt: number;
}

export type CancelReason =
  | "role-not-writer"
  | "page-unmount"
  | "task-change"
  | "timeout"
  | "user"
  | "consumed";

export interface LaunchCoordinator {
  pendingLaunch: PendingLaunch | null;
  dispatchAutoLaunch: (commands: CopyCommandForms, resume: boolean) => number;
  consumeLaunch: (token: number) => void;
  cancelLaunch: (reason: CancelReason) => void;
  /** Last cancel reason (for diagnostics + tooltip surfaces). */
  lastCancelReason: CancelReason | null;
}

/** Token returned by `dispatchAutoLaunch` for a launch dropped because its task is no longer the current one (0 = no provider). */
export const DROPPED_LAUNCH = -1;

const NO_OP_COORDINATOR: LaunchCoordinator = {
  pendingLaunch: null,
  dispatchAutoLaunch: () => 0,
  consumeLaunch: () => undefined,
  cancelLaunch: () => undefined,
  lastCancelReason: null,
};

const LaunchCoordinatorCtx = createContext<LaunchCoordinator>(NO_OP_COORDINATOR);

export function useLaunchCoordinator(): LaunchCoordinator {
  return useContext(LaunchCoordinatorCtx);
}

export interface LaunchCoordinatorProviderProps {
  children: ReactNode;
  /**
   * What the pending launch belongs to (the task id). A task switch keeps the
   * same route element, so this provider survives /tasks/A -> /tasks/B; when the
   * key changes, a launch that has not run yet is cancelled ("task-change") so
   * task A's command can never be typed into task B's terminal. Compared during
   * render (not in an effect), so a launch the new task's own effect dispatches
   * in the same commit is kept, and StrictMode's effect replays do not matter.
   */
  scopeKey?: string;
  /**
   * Pending-launch lifetime ceiling. After this many ms, an unconsumed
   * pending entry is auto-cancelled with reason "timeout" and the CTA
   * re-enables. Default 30s — tuned to cover slow shell boots
   * (200-2000 ms .bashrc / $PROFILE) plus a comfortable margin.
   */
  pendingTimeoutMs?: number;
}

export function LaunchCoordinatorProvider({
  children,
  scopeKey,
  pendingTimeoutMs = 30_000,
}: LaunchCoordinatorProviderProps) {
  const [pendingLaunch, setPendingLaunch] = useState<PendingLaunch | null>(null);
  const [lastCancelReason, setLastCancelReason] = useState<CancelReason | null>(null);
  const tokenRef = useRef(0);
  const pendingTokenRef = useRef<number | null>(null);
  const [scope, setScope] = useState(scopeKey);
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  if (scope !== scopeKey) {
    setScope(scopeKey);
    // undefined -> id is the page resolving its task, not a switch.
    if (pendingLaunch && scope !== undefined) {
      pendingTokenRef.current = null;
      setPendingLaunch(null);
      setLastCancelReason("task-change");
    }
  }

  // Mirror of the state for consumeLaunch's identity check. Render-written refs can briefly run ahead of the commit (a transition render);
  // the failure mode is a dropped launch, never a mis-targeted one.
  pendingTokenRef.current = pendingLaunch?.launchToken ?? null;

  // Bound to the scope it was created in: a CTA awaits POST /launch and only then calls this, so a click on task A
  // that resolves after the person moved to task B arrives here with A's (stale) scope and is dropped.
  const dispatchAutoLaunch = useCallback(
    (commands: CopyCommandForms, resume: boolean): number => {
      if (scope !== undefined && scopeRef.current !== scope) {
        setLastCancelReason("task-change");
        return DROPPED_LAUNCH;
      }
      tokenRef.current += 1;
      const token = tokenRef.current;
      pendingTokenRef.current = token;
      setLastCancelReason((r) => (r === "timeout" ? null : r)); // R-19e: each timeout is its own event for the notice
      setPendingLaunch({ launchToken: token, commands, resume, expiresAt: Date.now() + pendingTimeoutMs });
      return token;
    },
    [scope, pendingTimeoutMs],
  );

  const consumeLaunch = useCallback((token: number) => {
    // Only the live token counts: a late consume of a cancelled launch (task A) must not overwrite "task-change".
    if (pendingTokenRef.current !== token) return;
    pendingTokenRef.current = null;
    setPendingLaunch(null);
    setLastCancelReason("consumed");
  }, []);

  const cancelLaunch = useCallback((reason: CancelReason) => {
    pendingTokenRef.current = null;
    setPendingLaunch(null);
    setLastCancelReason(reason);
  }, []);

  // Auto-cancel when the pending entry expires.
  useEffect(() => {
    if (!pendingLaunch) return;
    const remaining = pendingLaunch.expiresAt - Date.now();
    if (remaining <= 0) {
      cancelLaunch("timeout");
      return;
    }
    const t = setTimeout(() => cancelLaunch("timeout"), remaining);
    return () => clearTimeout(t);
  }, [pendingLaunch, cancelLaunch]);

  const value = useMemo<LaunchCoordinator>(
    () => ({
      pendingLaunch,
      dispatchAutoLaunch,
      consumeLaunch,
      cancelLaunch,
      lastCancelReason,
    }),
    [pendingLaunch, dispatchAutoLaunch, consumeLaunch, cancelLaunch, lastCancelReason],
  );

  return (
    <LaunchCoordinatorCtx.Provider value={value}>
      {children}
    </LaunchCoordinatorCtx.Provider>
  );
}
