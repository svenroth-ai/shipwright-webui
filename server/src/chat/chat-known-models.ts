/*
 * chat-known-models.ts — the model list the CLI last reported, kept in memory for the life of the server (FR-01.86, O-3, O-6).
 *
 * No file, no setting. A chat that has no process yet shows it (the default model's name, the menu entries); the server
 * checks a chosen model against it before it writes `set_model` or a spawn argument. Without a list the fixed three
 * aliases are allowed.
 */
import type { ChatModelChoice } from "./chat-types.js";

const FALLBACK = ["opus", "sonnet", "haiku"];
let known: ChatModelChoice[] = [];

export function rememberModels(list: ChatModelChoice[]): void {
  if (list.length > 0) known = list;
}

export function knownModels(): ChatModelChoice[] {
  return known;
}

/** Test seam: forget the list. */
export function forgetModels(): void {
  known = [];
}

/** Is `value` an alias the CLI listed (the default entry is chosen with `null`, never by name), or one of the fixed three before a list is known? */
export function isOfferedModel(value: string): boolean {
  const names = known.length > 0 ? known.filter((m) => m.value !== "default").map((m) => m.value) : FALLBACK;
  return names.includes(value);
}

/** May a REMEMBERED model reach `--model` at spawn? Any alias or resolved id the CLI listed; with no list known, what was stored stays (it was shape-checked, or the CLI confirmed it). */
export function survivesSpawn(value: string): boolean {
  return known.length === 0 || known.some((m) => m.value === value || m.model === value);
}
