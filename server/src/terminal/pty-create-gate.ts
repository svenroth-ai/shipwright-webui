/*
 * pty-create-gate.ts — who may create a task's pty (assistant-sessions WU
 * 4A1, spike WU S verdict "the start route owns the PTY of an assistant
 * task").
 *
 * `PtyManager.spawn()` is idempotent ensure-or-create, and three sites create
 * a shell pty for any task on demand: the WS upgrade, the prewarm route and
 * the paste-image route. For a task one of Leadwright's assistants claimed,
 * a shell created there would carry none of the assistant's environment and
 * the start route's own spawn would then be silently ignored. The gate is
 * asked before a SHELL pty is created; a non-null answer is the refusal
 * reason. The start route's own Claude Code spawn (`PtySpawnOpts.claude`) is never
 * gated.
 */

/** Returns null to allow a shell pty for `taskId`, else the refusal reason. */
/** `adopting`: a shell that already exists is being re-registered after a server restart; that is an attach, not a create (a shown-as-chat verdict must not refuse it). */
export type PtyCreateGate = (taskId: string, adopting?: boolean) => string | null;

/** The refusal reasons that come from the chat/terminal switch (one list for every route that maps them to a 409). */
export function isChatGateReason(reason: string): boolean {
  return reason === "chat_session_running" || reason === "view_switching" || reason === "chat_view";
}

export class PtyCreateRefusedError extends Error {
  readonly reason: string;
  constructor(taskId: string, reason: string) {
    super(`pty-manager: no shell is created for task '${taskId}': ${reason}`);
    this.name = "PtyCreateRefusedError";
    this.reason = reason;
  }
}

/** A terminal of this task may still be running in the PTY host: starting a second one beside it is refused (DO-NOT #5). */
export class PtyStrandedError extends Error {
  readonly code = "terminal_still_running";
  constructor(readonly taskId: string) {
    super("The earlier terminal of this task may still be running in the terminal host. Wait until it has ended, or restart the server so it can be picked up again; a second terminal is not started beside it.");
    this.name = "PtyStrandedError";
  }
}
