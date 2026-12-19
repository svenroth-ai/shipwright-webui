/** The notice a chat shows when it is ended from outside (FR-01.86). */
import type { ChatEndReason } from "./chat-types.js";

export function endText(reason: ChatEndReason): string | undefined {
  switch (reason) {
    case "task_closed": return "The task was closed.";
    case "stopped": return "The chat was stopped.";
    case "idle_timeout": return "The chat was idle for too long and has been stopped.";
    default: return undefined;
  }
}
