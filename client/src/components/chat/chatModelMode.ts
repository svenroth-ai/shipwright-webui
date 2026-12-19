/*
 * chatModelMode — the model and permission-mode choices of the chat (FR-01.86, AC-6, E-17).
 * `bypassPermissions` is never offered. Pure tables with tests.
 */
import type { ChatMode } from "../../types/chatWire";

export interface ModeOption { value: ChatMode; label: string; hint: string }

export const MODE_OPTIONS: ModeOption[] = [
  { value: "default", label: "Ask before edits", hint: "Claude asks before it changes anything" },
  { value: "acceptEdits", label: "Accept edits", hint: "File edits go through without asking" },
  { value: "auto", label: "Auto", hint: "Claude decides what needs asking" },
  { value: "plan", label: "Plan mode", hint: "Claude plans first and changes nothing" },
];

export function modeLabel(mode: ChatMode | null): string {
  return MODE_OPTIONS.find((o) => o.value === (mode ?? "default"))?.label ?? "Ask before edits";
}

export interface ModelOption { value: string | null; label: string }

/** `null` is Default: no model argument. The others are sent as aliases. */
export const MODEL_OPTIONS: ModelOption[] = [
  { value: null, label: "Default" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

const FAMILIES: [string, string][] = [["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"]];

/** "Default" for none, the family whose name the confirmed id contains, otherwise the id as it is. */
export function modelLabel(model: string | null): string {
  if (model === null || model === "") return "Default";
  const lower = model.toLowerCase();
  return FAMILIES.find(([key]) => lower.includes(key))?.[1] ?? model;
}

/** Which option is checked in the menu for the confirmed model. */
export function modelChecked(model: string | null, option: ModelOption): boolean {
  if (option.value === null) return model === null || model === "" || !FAMILIES.some(([key]) => model.toLowerCase().includes(key));
  return model !== null && model.toLowerCase().includes(option.value);
}
