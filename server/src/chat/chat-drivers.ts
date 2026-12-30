/* chat-drivers.ts — which driver answers for a task (FR-01.86). One today; a Codex task is refused before this (chat-checks.ts). */
import type { ChatDriver } from "./chat-driver.js";
import { claudeDriver } from "./chat-driver-claude.js";

export const driverFor = (_task?: { runtime?: string }): ChatDriver => claudeDriver;
