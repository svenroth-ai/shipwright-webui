/*
 * chatModelMode — the model and permission-mode choices of the chat (FR-01.86, AC-6, E-17).
 * `bypassPermissions` is never offered. Pure tables with tests.
 */
import type { ChatMode, ChatModelChoice } from "../../types/chatWire";

export interface ModeOption { value: ChatMode; label: string; short: string; hint: string }

export const MODE_OPTIONS: ModeOption[] = [
  { value: "default", label: "Ask before edits", short: "Ask", hint: "Claude asks before it changes anything" },
  { value: "acceptEdits", label: "Accept edits", short: "Edits", hint: "File edits go through without asking" },
  { value: "auto", label: "Auto", short: "Auto", hint: "Claude decides what needs asking" },
  { value: "plan", label: "Plan mode", short: "Plan", hint: "Claude plans first and changes nothing" },
];

export function modeLabel(mode: ChatMode | null): string {
  return MODE_OPTIONS.find((o) => o.value === (mode ?? "default"))?.label ?? "Ask before edits";
}

/** The short chip label for narrow screens. */
export function modeShort(mode: ChatMode | null): string {
  return MODE_OPTIONS.find((o) => o.value === (mode ?? "default"))?.short ?? "Ask";
}

/** A process exists from the first init until the chat ends; only then a model cannot be dropped (E-17). */
export function hasLiveProcess(meta: { status: string; sessionId: string | null } | null): boolean {
  return meta !== null && meta.status !== "ended" && meta.sessionId !== null;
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

function family(model: string | null): string | undefined {
  if (model === null || model === "") return undefined;
  const lower = model.toLowerCase();
  return FAMILIES.find(([key]) => lower.includes(key))?.[1];
}

/** Digits after the family: a major of one or two digits, then an optional minor; an eight digit date suffix is no version. */
const VERSION = /(?:opus|sonnet|haiku)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?/;

/** "Default" for none, family and version ("Sonnet 5.5") read from the confirmed id, the family alone when the id has no version, otherwise the id as it is. */
export function modelLabel(model: string | null): string {
  if (model === null || model === "") return "Default";
  const name = family(model);
  if (name === undefined) return model;
  const m = VERSION.exec(model.toLowerCase());
  if (!m) return name;
  return `${name} ${m[2] === undefined ? m[1] : `${m[1]}.${m[2]}`}`;
}

/** Which option is checked in the menu for the confirmed model. */
export function modelChecked(model: string | null, option: ModelOption): boolean {
  if (option.value === null) return model === null || model === "" || !FAMILIES.some(([key]) => model.toLowerCase().includes(key));
  return model !== null && model.toLowerCase().includes(option.value);
}

/** Narrow-screen model label: the family name, "Default", or an unknown id cut to 10 characters. */
export function modelShort(model: string | null): string {
  const full = family(model) ?? modelLabel(model);
  return full.length > 10 ? `${full.slice(0, 9)}...` : full;
}

/** The menu entry's words: family and version like the pill, from the id the CLI says the alias resolves to; the plain family name until it did. */
export function modelOptionLabel(option: ModelOption, models: ChatModelChoice[] | undefined): string {
  if (option.value === null) return option.label;
  const id = models?.find((m) => m.value === option.value)?.model;
  return id === undefined ? option.label : modelLabel(id);
}
