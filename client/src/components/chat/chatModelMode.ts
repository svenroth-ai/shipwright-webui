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

export interface ModelOption { value: string | null; label: string; /** The id the CLI says the entry resolves to. */ model?: string }

/** The words for "no `defaultModel` set" where the default itself is chosen. */
export const CLAUDE_DEFAULT_LABEL = "Claude's default";

/** `null` is Default: the default model (ChatModelMenu.tsx). The others are sent as aliases. */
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

/** An id of a family this code does not know: `claude-fable-5-2` reads "Fable 5.2" by the same rule. */
const GENERIC = /^claude-([a-z]+)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?/;

/** "Default" for none, family and version ("Sonnet 5.5") read from the confirmed id, the family alone when the id has no version, otherwise the id as it is. */
export function modelLabel(model: string | null): string {
  if (model === null || model === "") return "Default";
  const name = family(model);
  if (name === undefined) {
    const g = GENERIC.exec(model.toLowerCase());
    return g ? `${g[1]!.charAt(0).toUpperCase()}${g[1]!.slice(1)} ${g[3] === undefined ? g[2] : `${g[2]}.${g[3]}`}` : model;
  }
  const m = VERSION.exec(model.toLowerCase());
  if (!m) return name;
  return `${name} ${m[2] === undefined ? m[1] : `${m[1]}.${m[2]}`}`;
}

/** The ONE entry that stands for the confirmed model: the exact alias, else the exact resolved id, else the longest alias the id contains, else none (Default). */
function checkedOption(model: string | null, options: ModelOption[]): ModelOption | undefined {
  if (model === null || model === "") return undefined;
  const real = options.filter((o) => o.value !== null);
  const lower = model.toLowerCase();
  return real.find((o) => o.value === model)
    ?? real.find((o) => o.model !== undefined && o.model === model)
    ?? real.filter((o) => lower.includes(o.value!.toLowerCase())).sort((a, b) => b.value!.length - a.value!.length)[0];
}

/** Which option is checked in the menu for the confirmed model: exactly one. */
export function modelChecked(model: string | null, option: ModelOption, options: ModelOption[] = MODEL_OPTIONS): boolean {
  const hit = checkedOption(model, options);
  return hit === undefined ? option.value === null : hit.value === option.value;
}

/** The menu: Default first, then the CLI's own models in the CLI's order (its display name when it sent one, else the label read from the id); the fixed four until the CLI listed any. */
export function modelOptions(models: ChatModelChoice[] | undefined): ModelOption[] {
  const listed = (models ?? []).filter((m) => m.value !== "default");
  if (listed.length === 0) return MODEL_OPTIONS;
  return [MODEL_OPTIONS[0]!, ...listed.map((m) => ({ value: m.value, label: m.name ?? modelLabel(m.model), model: m.model }))];
}

/** The model id the pill stands for: the chat's own (an alias resolved through the list), else what Default stands for, else none. */
export function pillModel(model: string | null, models: ChatModelChoice[] | undefined): string | null {
  if (model !== null && model !== "") return models?.find((m) => m.value === model)?.model ?? model;
  return models?.find((m) => m.value === "default")?.model ?? null;
}

/** The pill's words: the chat's own model (an alias the CLI listed reads as its entry), else the model "Default" stands for once the CLI said it, else "Default". */
export function pillLabel(model: string | null, models: ChatModelChoice[] | undefined): string {
  if (model !== null && model !== "") {
    const hit = models?.find((m) => m.value === model); // the CLI may confirm the alias itself
    return hit === undefined ? modelLabel(model) : hit.name ?? modelLabel(hit.model);
  }
  const d = models?.find((m) => m.value === "default")?.model;
  return d === undefined ? "Default" : modelLabel(d);
}

/** Narrow-screen model label: the family name, "Default", or an unknown id cut to 10 characters. */
export function modelShort(model: string | null): string {
  const full = family(model) ?? modelLabel(model);
  return full.length > 10 ? `${full.slice(0, 9)}...` : full;
}

/** The menu entry's words: family and version like the pill, from the id the CLI says the alias resolves to; the plain family name until it did. */
export function modelOptionLabel(option: ModelOption, models: ChatModelChoice[] | undefined): string {
  if (option.value === null) return option.label;
  const hit = models?.find((m) => m.value === option.value);
  return hit === undefined ? option.label : hit.name ?? modelLabel(hit.model);
}
