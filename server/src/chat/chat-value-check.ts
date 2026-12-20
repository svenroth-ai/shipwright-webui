/*
 * chat-value-check.ts — the pure checks of a mode and a model name (FR-01.86), run BEFORE any state check
 * so an unknown mode or model always answers the same code. `ChatSession.checkMode` / `checkModel` delegate here.
 */
import { ChatRefusal, isChatMode, type ChatMode } from "./chat-types.js";

export function checkMode(mode: string): ChatMode {
  if (!isChatMode(mode)) throw new ChatRefusal("invalid_mode", "mode must be one of default, acceptEdits, auto, plan");
  return mode;
}

export function checkModel(model: string): string {
  const clean = model.trim();
  if (clean === "" || clean.startsWith("-") || clean.length > 100 || !/^[A-Za-z0-9._:\-[\]]+$/.test(clean)) throw new ChatRefusal("invalid_model");
  return clean;
}
