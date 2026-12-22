/*
 * chat-commands.ts — the slash commands a chat offers (FR-01.86, unit 3b, E-2, E-3, E-4).
 *
 * Pure. Claude answers the `initialize` control request with `response.commands`, an array
 * of objects. ONLY that array is read here: the answer also carries the account's e-mail
 * address, a process id and home-folder paths, and none of it is stored, forwarded or logged.
 * A CLI update that renames a field touches this module and the live contract test only.
 */
import type { ChatCommand, ChatCommandKind } from "./chat-types.js";

/** The built-in commands that are proven to work in a chat (live contract). `model` is left out: the model control already does it. */
export const OFFERED_BUILTINS: ReadonlySet<string> = new Set(["compact", "context", "usage", "effort", "mcp", "recap", "goal", "skill-doctor", "reload-skills"]);

/** Never offered, whatever Claude reports; Claude's own aliases for `clear` are added to these at run time. */
export const CLEAR_NAMES: readonly string[] = ["clear", "reset", "new"];

/** The command that opens the credits page in a browser on the computer that runs the CLI: never passed on. Its aliases ride in `clearNames` behind this prefix. */
export const CREDITS_NAME = "usage-credits";
export const CREDITS_ALIAS_PREFIX = "credits:";

export const COMMAND_LIMITS = { read: 1000, offered: 500, name: 120, description: 200, hint: 80 } as const;

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_:.-]*$/;

/** The `terminal_slash_commands` names of the CLI's start line: commands that only work in the terminal UI. Same strict name pattern, at most 100. */
export function readTerminalNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((n): n is string => typeof n === "string" && n.length <= COMMAND_LIMITS.name && NAME_RE.test(n)).slice(0, 100).map((n) => n.toLowerCase());
}

/** What one valid answer teaches: the list to offer and the names that clear the conversation. */
export interface CommandSet {
  commands: ChatCommand[];
  /** Lower case: `clear`, `reset`, `new` and every alias Claude reports for `clear`. */
  clearNames: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A short plain string: control characters removed, clipped. */
function plain(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  let out = "";
  for (const ch of v) {
    const code = ch.codePointAt(0) as number;
    out += code < 0x20 || (code >= 0x7f && code < 0xa0) ? " " : ch;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, max);
}

function kindOf(entry: Record<string, unknown>): ChatCommandKind {
  if (entry.builtin === true) return "builtin";
  return entry.source === "project" ? "project" : "skill";
}

/**
 * Read the `response` object of the `initialize` answer. Returns null when it holds no valid `commands`
 * array (that means "no list", never "an empty list"); a valid empty array is an empty set.
 */
export function readCommands(response: unknown): CommandSet | null {
  if (!isObj(response) || !Array.isArray(response.commands)) return null;
  const byName = new Map<string, ChatCommand>();
  const clear = new Set<string>(CLEAR_NAMES);
  const credits = new Set<string>();
  for (const raw of response.commands.slice(0, COMMAND_LIMITS.read)) {
    if (!isObj(raw)) continue;
    const name = raw.name;
    if (typeof name !== "string" || name.length < 1 || name.length > COMMAND_LIMITS.name || !NAME_RE.test(name)) continue;
    if (name.toLowerCase() === "clear" && Array.isArray(raw.aliases)) {
      for (const a of raw.aliases) if (typeof a === "string" && a.length <= COMMAND_LIMITS.name && NAME_RE.test(a)) clear.add(a.toLowerCase());
    }
    if (name.toLowerCase() === CREDITS_NAME && Array.isArray(raw.aliases)) {
      for (const a of raw.aliases) if (typeof a === "string" && a.length <= COMMAND_LIMITS.name && NAME_RE.test(a)) credits.add(a.toLowerCase());
    }
    if (byName.has(name)) continue;
    byName.set(name, { name, description: plain(raw.description, COMMAND_LIMITS.description), argumentHint: plain(raw.argumentHint, COMMAND_LIMITS.hint), kind: kindOf(raw) });
  }
  const commands = Array.from(byName.values())
    .filter((c) => !clear.has(c.name.toLowerCase()) && !credits.has(c.name.toLowerCase()) && c.name.toLowerCase() !== CREDITS_NAME && (c.kind !== "builtin" || OFFERED_BUILTINS.has(c.name)))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, COMMAND_LIMITS.offered);
  return { commands, clearNames: [...clear, ...Array.from(credits, (a) => CREDITS_ALIAS_PREFIX + a)] };
}
