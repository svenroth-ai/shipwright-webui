/* chat-drivers.ts — which driver answers for a task (FR-01.86). One today; a client without a driver is refused, never given Claude's. */
import type { ChatDriver } from "./chat-driver.js";
import { claudeDriver } from "./chat-driver-claude.js";
import { ChatRefusal } from "./chat-types.js";

export function driverFor(task?: { runtime?: string }): ChatDriver {
  if (task?.runtime !== undefined && task.runtime !== "claude") throw new ChatRefusal("codex_task", "chat does not run Codex tasks yet");
  return claudeDriver;
}
