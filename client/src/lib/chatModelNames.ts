/*
 * chatModelNames — the fixed model aliases and how a model id reads (FR-01.86). Shared by the chat's model menu
 * (components/chat/chatModelMode.ts) and the default model row of Settings, which may not import from the chat.
 */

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

export function family(model: string | null): string | undefined {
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
