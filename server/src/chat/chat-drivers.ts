/*
 * chat-drivers.ts — which driver answers for a task (FR-01.86). A client without a driver is refused, never given
 * Claude's. A Codex driver holds one chat's thread and turn ids, so each call makes a new one.
 */
import type { ChatDriver } from "./chat-driver.js";
import { claudeDriver } from "./chat-driver-claude.js";
import { ChatRefusal } from "./chat-types.js";
import { codexDriver, type CodexPorts } from "./codex/codex-driver.js";
import { isCodextender } from "./codex-mode.js";

/** For a caller that only reads what needs no program (the older-page route). */
const NO_PORTS: CodexPorts = {
  spawn: () => { throw new ChatRefusal("spawn_failed", "this route starts no program"); },
  env: () => ({}),
};

export interface DriverTask { runtime?: string; codexIntegrationMode?: string; threadId?: string }

export function driverFor(task?: DriverTask, ports: CodexPorts = NO_PORTS): ChatDriver {
  if (task?.runtime === undefined || task.runtime === "claude") return claudeDriver;
  // Codextender drives `claude` in a terminal; it is not the Codex app-server.
  if (task.runtime === "codex" && !isCodextender(task)) return codexDriver(ports);
  throw new ChatRefusal("codex_task", "chat does not run this task");
}
