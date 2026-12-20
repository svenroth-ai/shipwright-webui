/** The notice a chat shows when it is ended from outside (FR-01.86). */
import type { ChatEndReason } from "./chat-types.js";

export const SESSION_SWITCHED_TEXT = "Claude switched to another session, so this chat was stopped. The task keeps its history.";

export function endText(reason: ChatEndReason): string | undefined {
  switch (reason) {
    case "task_closed": return "The task was closed.";
    case "stopped": return "The chat was stopped.";
    case "idle_timeout": return "The chat was idle for too long and has been stopped.";
    case "view_switched": return "The task was switched to the terminal, so the chat was stopped.";
    case "session_switched": return SESSION_SWITCHED_TEXT;
    case "made_room": return "This chat was stopped to make room for another one. Send a message to continue.";
    case "task_taken": return "This task is no longer run as a chat (an assistant or another runtime took it over), so the chat was stopped.";
    default: return undefined;
  }
}
