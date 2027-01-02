/*
 * taskViewMode — which surface the centre pane of a task shows (FR-01.86, AC-1, E-9..E-11).
 * Pure: the setting and the task in, an answer out. The page decides once per mount and task
 * (hooks/useTaskView.ts); nothing here reads the network.
 */
import type { ExternalTask } from "./externalApi";

export type TaskView = "pending" | "terminal" | "chat";

type EligibilityFields = Pick<ExternalTask, "runtime" | "claimToken" | "claimedBy" | "leadTaskKind" | "assistantSession"> & { view?: ExternalTask["view"]; codexIntegrationMode?: string };

/** Tasks the chat engine refuses by design keep the terminal even when the setting says chat (E-11). */
export function taskCanRunAsChat(task: EligibilityFields): boolean {
  if ((task.runtime === "codex" && task.codexIntegrationMode === "codextender") || task.claimToken) return false; // as the server's chatIneligibility: a claimed task is the assistant's
  return task.claimedBy === undefined && task.leadTaskKind === undefined && task.assistantSession === undefined;
}

/** Only a loaded `taskView === "chat"` on an eligible task that has not been switched to the terminal is chat; everything else is the terminal (unit 4). */
export function taskUsesChat(taskView: string | undefined, task: EligibilityFields): boolean {
  return taskView === "chat" && taskCanRunAsChat(task) && task.view !== "terminal";
}

/** What the empty chat of a task says. A never-started task that has a start command waits for Start (FR-01.86 unit 3, E-16). */
export const START_WAITING_HINT = "Press Start to begin this task, or write a message.";

/** Said when pressing Start would send nothing (a plain task, or a Start that already answered "nothing to send"). */
export const NEUTRAL_EMPTY_HINT = "Write a message to begin.";

/** A saved 2.0 draft: only its Launch begins it, so the empty chat does not invite a message. */
export const SW_DRAFT_HINT = "Launch this draft first.";

/** `nothingSent`: a Start already answered started:false for this page, so the hint must not invite another press. */
export function emptyChatHint(task: Pick<ExternalTask, "state" | "launchedAt" | "firstJsonlObservedAt" | "actionId" | "description">, nothingSent = false): string | undefined {
  const neverStarted = task.state === "draft" && !task.launchedAt && !task.firstJsonlObservedAt;
  if (!neverStarted) return nothingSent ? NEUTRAL_EMPTY_HINT : undefined;
  // A plain action sends the description as its start text; a task with no action sends nothing (the legacy path).
  const sendsText = task.actionId === "new-plain" ? Boolean(task.description?.trim()) : task.actionId !== undefined;
  const hasStartCommand = sendsText && !nothingSent;
  return hasStartCommand ? START_WAITING_HINT : NEUTRAL_EMPTY_HINT;
}

/** What the task page decided to show; declared here (not beside the React context) so plain modules can type against it. */
export interface TaskViewValue {
  view: TaskView;
  /** The setting changed while the page was open: the pane does not swap, a notice asks for a reload (E-10). */
  settingChanged: boolean;
  /** Shows the tab that holds the chat (desktop "Files & Chat", phone "Chat"): Start, "Open chat", the trust button (E-14). */
  showWorkspace: () => void;
  /** The server answered chat while this page shows the terminal: the reload notice appears, nothing is dispatched (E-3). */
  requestReload: () => void;
  /** A Start answered "nothing to send" for this page: the empty chat must not keep inviting a press (E-16). Optional so stubs need not set it. */
  nothingSent?: boolean;
  markNothingSent?: () => void;
  /** The "View" row of the info panel (unit 4): the page decided chat (Settings) for a task the chat can run. Optional so stubs need not set it. */
  canSwitch?: boolean;
  /** A switch is in flight: every instance of the row is disabled. */
  switching?: boolean;
  /** The line under the row naming why the last switch did not happen; cleared by the next attempt. */
  viewProblem?: string | null;
  /** The server asked for a confirmation for the switch to `to`, naming what would be stopped (null: it did not say). Only set while `to` is still the direction the row would switch to. */
  confirmFor?: { to: "chat" | "terminal"; running: "answer" | "terminal" | null } | null;
  /** Switches this task to `to`; resolves true when the server answered 200. `confirm` repeats the request after a yes. */
  switchView?: (to: "chat" | "terminal", confirm?: boolean) => Promise<boolean>;
  /** Closes the inline yes/no without switching. */
  dismissConfirm?: () => void;
  /** Puts a task the server just answered (a launch that made it a terminal task) into the page, so the view follows at once. */
  adoptTask?: (task: ExternalTask) => void;
  /** The chat refused because the stored view is terminal (or ended for it): re-reads the task so this tab follows. */
  /** Re-reads the task; answers the view the FRESH task is shown in (decided on the data itself, not on a render). */
  refreshTask?: () => void | Promise<void | "chat" | "terminal">;
  /** The terminal session of this task was just ended by a switch to the chat (R-1): a chat start can be refused for a few seconds. */
  justLeftTerminal?: boolean;
}
