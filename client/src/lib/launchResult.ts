/*
 * launchResult - what the launch route answers and what each caller does with it (FR-01.86,
 * unit 3, E-3, E-14). The route answers `target: "terminal"` with the command strings, or
 * `target: "chat"` with none: the server has already started the chat, so no caller may copy,
 * type or store a command for it. The page and the server decide the view separately (the page
 * once per mount, the server per launch); the answer is the tie-breaker, in both directions.
 */
import type { ChatErrorCode } from "../types/chatWire";
import type { LaunchAnswer } from "../types/launchResult";
import { errorTextWith, hasRefusalText } from "./chatRefusalText";
import type { CopyCommandForms, ExternalTask } from "./externalApi";
import type { TaskViewValue } from "./taskViewMode";

export type LaunchResult = LaunchAnswer<ExternalTask, CopyCommandForms>;
export type ChatLaunchResult = Extract<LaunchResult, { target: "chat" }>;
export type TerminalLaunchResult = Extract<LaunchResult, { target: "terminal" }>;

/** What a caller does next: dispatch the commands as before, show the chat, or ask for a reload. */
export type LaunchRoute = "terminal" | "chat" | "reload";

/**
 * Follows the server's answer. Terminal while the page shows chat: the task is now a terminal task, so it is adopted and the commands are dispatched; if it is still shown as a chat, a visible notice and nothing is dispatched. Chat while the page shows the terminal: nothing to dispatch, the page asks for a reload.
 */
export function routeLaunchResult(result: LaunchResult, view: Pick<TaskViewValue, "view" | "showWorkspace" | "requestReload"> & Partial<Pick<TaskViewValue, "markNothingSent" | "refreshTask" | "adoptTask">>): LaunchRoute {
  if (result.target !== "chat") { // an answer without `target` is a terminal answer (older server, test stub)
    if (view.view === "chat") {
      // The server made the task a terminal task for this launch (R-17: the chat cannot take it): follow the task it sent, so the terminal
      // mounts, and let the caller dispatch this click's commands (the coordinator holds them until the fresh socket is ready).
      if (result.task?.view === "terminal" && view.adoptTask) {
        view.adoptTask(result.task);
        return "terminal";
      }
      // Still shown as a chat: say so, visibly, and type nothing into a view the user does not see.
      view.refreshTask?.();
      view.requestReload();
      return "reload";
    }
    return "terminal";
  }
  if (view.view === "terminal") {
    view.requestReload();
    return "reload";
  }
  if (result.started === false) view.markNothingSent?.();
  view.showWorkspace();
  return "chat";
}

/** The refusal code in the body of a failed launch (`HTTP 409 <url>: {"error":"..."}`), or null. One place for it (E-14). */
export function launchRefusalCode(err: unknown): ChatErrorCode | null {
  const message = err instanceof Error ? err.message : "";
  const at = message.indexOf('"error":"');
  if (at < 0) return null;
  const rest = message.slice(at + '"error":"'.length);
  const code = rest.slice(0, rest.indexOf('"'));
  return hasRefusalText(code) ? (code as ChatErrorCode) : null;
}

/** The task a refused launch carried (`view_not_saved`: the handover is stored, the launch state is not), or null. */
export function launchRefusalTask(err: unknown): ExternalTask | null {
  const message = err instanceof Error ? err.message : "";
  const at = message.indexOf("{");
  if (at < 0) return null;
  try {
    const body = JSON.parse(message.slice(at)) as { error?: unknown; task?: ExternalTask };
    return body.error === "view_not_saved" && body.task && typeof body.task === "object" ? body.task : null;
  } catch {
    return null;
  }
}

/** The `detail` sentence the server put in the body of a refused launch, or undefined. */
export function launchRefusalDetail(err: unknown): string | undefined {
  const message = err instanceof Error ? err.message : "";
  const at = message.indexOf("{");
  if (at < 0) return undefined;
  try {
    const body = JSON.parse(message.slice(at)) as { detail?: unknown };
    return typeof body.detail === "string" ? body.detail : undefined;
  } catch {
    return undefined;
  }
}

/** A failed launch in words: the chat's own texts for its refusals, the plain message for anything else. */
export function launchErrorText(err: unknown): string {
  const code = launchRefusalCode(err);
  return code ? errorTextWith(code, launchRefusalDetail(err)) : err instanceof Error ? err.message : String(err);
}

/** What a hand-off caller (create, launch, store the commands, navigate) needs from a launch answer. */
export type LaunchAnswerLike =
  | { commands: CopyCommandForms; target?: "terminal"; readinessChecked?: false }
  | { target: "chat"; started?: boolean };

/** The command strings of a terminal answer, or null for a chat answer: nothing to store, copy or type (E-3). */
export function commandsOf(answer: LaunchAnswerLike): CopyCommandForms | null {
  return "commands" in answer ? answer.commands : null;
}
