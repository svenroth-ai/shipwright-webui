/*
 * chat-continue-log.ts — the one log line for a continue that was not (or not provably) delivered (FR-01.86): the task id and
 * a code from a fixed set, never an error message, message text or a Remote Control address.
 */
export const logNotContinued = (taskId: string, reason: string): void => console.log(JSON.stringify({ level: "info", message: "chat not continued after restart", taskId, reason }));
