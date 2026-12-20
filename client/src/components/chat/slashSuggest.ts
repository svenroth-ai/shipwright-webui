/*
 * slashSuggest — which slash commands the message field offers for the text typed so far
 * (FR-01.86, unit 3b, AC-1, AC-2, E-13, E-15). Pure: no React, no DOM.
 */
import type { ChatCommand, ChatCommandKind } from "../../types/chatWire";

/** The list opens only while the WHOLE text is a slash followed by non-space characters. */
export const SLASH_OPEN_RE = /^\/[^\s]*$/;

export const KIND_LABEL: Record<ChatCommandKind, string> = { builtin: "built-in", project: "project", skill: "skill" };

const byName = (a: ChatCommand, b: ChatCommand): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * Names that start with the typed text first, then names that contain it, each group by name; case-insensitive.
 * Empty when the text does not open the list or nothing matches.
 */
export function matchCommands(text: string, commands: readonly ChatCommand[]): ChatCommand[] {
  if (!SLASH_OPEN_RE.test(text)) return [];
  const q = text.slice(1).toLowerCase();
  const starts: ChatCommand[] = [];
  const contains: ChatCommand[] = [];
  for (const c of commands) {
    const i = c.name.toLowerCase().indexOf(q);
    if (i === 0) starts.push(c);
    else if (i > 0) contains.push(c);
  }
  return [...starts.sort(byName), ...contains.sort(byName)];
}

/** What the field holds after a pick: a slash, the name and one space. */
export const pickedText = (c: ChatCommand): string => `/${c.name} `;
