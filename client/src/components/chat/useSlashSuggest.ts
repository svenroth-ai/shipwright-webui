/*
 * useSlashSuggest — the state of the command list above the message field (FR-01.86, unit 3b, AC-1..AC-4, E-13).
 *
 * Open while the text matches the opening rule and at least one command matches, unless the user pressed Escape:
 * then it stays closed until the text stops matching the opening rule once (a space, a line break, no slash) or the
 * field is emptied. The highlighted entry starts at the top and returns there whenever the typed text changes.
 */
import { useEffect, useState } from "react";

import type { ChatCommand } from "../../types/chatWire";
import { matchCommands, SLASH_OPEN_RE } from "./slashSuggest";

export interface SlashSuggest {
  open: boolean;
  matches: ChatCommand[];
  active: number;
  /** Moves the highlight by `delta`, wrapping at both ends. */
  move: (delta: number) => void;
  /** Escape: closes the list until the text stops matching once. */
  dismiss: () => void;
}

export function useSlashSuggest(text: string, commands: readonly ChatCommand[]): SlashSuggest {
  const [dismissed, setDismissed] = useState(false);
  const [cursor, setCursor] = useState<{ text: string; index: number }>({ text, index: 0 });

  useEffect(() => {
    if (!SLASH_OPEN_RE.test(text)) setDismissed(false);
  }, [text]);

  const matches = matchCommands(text, commands);
  const open = !dismissed && matches.length > 0;
  // The highlight is the first entry on EVERY change of the text: going back to an earlier text does not bring the old position back.
  if (cursor.text !== text) setCursor({ text, index: 0 });
  const active = cursor.text === text ? Math.min(cursor.index, Math.max(matches.length - 1, 0)) : 0;

  return {
    open,
    matches,
    active,
    move: (delta) => setCursor({ text, index: (active + delta + matches.length) % Math.max(matches.length, 1) }),
    dismiss: () => setDismissed(true),
  };
}
