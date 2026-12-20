/*
 * handover-set.ts — the tasks whose chat <-> terminal handover is running right now
 * (FR-01.86, unit 4, R-3).
 *
 * In memory, per server process: the route holds a task from its first write until it answers.
 * While a task is in the set the terminal's create gate and the chat start refuse `view_switching`,
 * so a second tab or a prewarm cannot create a shell, and a message cannot start a chat, while the
 * way to the other side is still being walked.
 */
const switching = new Set<string>();

/** Take the task; false when a handover of it is already running. */
export function beginHandover(taskId: string): boolean {
  if (switching.has(taskId)) return false;
  switching.add(taskId);
  return true;
}

export function endHandover(taskId: string): void {
  switching.delete(taskId);
}

export function isHandingOver(taskId: string): boolean {
  return switching.has(taskId);
}
