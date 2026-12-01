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
export type PtyCreateGate = (taskId: string) => string | null;

export class PtyCreateRefusedError extends Error {
  readonly reason: string;
  constructor(taskId: string, reason: string) {
    super(`pty-manager: no shell is created for task '${taskId}': ${reason}`);
    this.name = "PtyCreateRefusedError";
    this.reason = reason;
  }
}
