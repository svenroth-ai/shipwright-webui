/*
 * ChatCommandMenu — the list of slash commands above the message field (FR-01.86, unit 3b, AC-1, AC-9, E-12, E-15).
 *
 * A plain list box, not a dropdown-menu primitive: those take the focus, and the focus has to stay in the text
 * field so the phone keyboard stays open. Pressing an entry never moves the focus (mousedown is prevented), the
 * field's own key handling does the keyboard part. Names, hints and descriptions are rendered as text only.
 */
import { useEffect, useRef } from "react";

import type { ChatCommand } from "../../types/chatWire";
import { KIND_LABEL } from "./slashSuggest";

interface Props {
  /** Prefix of the element ids; the field points at the list and the active option through them. */
  id: string;
  matches: ChatCommand[];
  active: number;
  onPick: (command: ChatCommand) => void;
}

export const optionId = (id: string, index: number): string => `${id}-opt-${index}`;

export function ChatCommandMenu({ id, matches, active, onPick }: Props) {
  const list = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    // Scroll the list itself and nothing else (scrollIntoView would move every scrollable ancestor, the page included).
    const ul = list.current;
    const li = ul?.querySelector<HTMLElement>(`[id="${optionId(id, active)}"]`);
    if (!ul || !li) return;
    const top = li.offsetTop;
    const bottom = top + li.offsetHeight;
    if (top < ul.scrollTop) ul.scrollTop = top;
    else if (bottom > ul.scrollTop + ul.clientHeight) ul.scrollTop = bottom - ul.clientHeight;
  }, [id, active]);

  return (
    <ul ref={list} id={id} role="listbox" aria-label="Commands" className="chat-cmds" data-testid="chat-commands">
      {matches.map((c, i) => (
        <li
          key={c.name}
          id={optionId(id, i)}
          role="option"
          aria-selected={i === active}
          className="chat-cmd"
          data-active={i === active ? "" : undefined}
          data-testid="chat-command"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c)}
        >
          <span className="chat-cmd-main">
            <span className="chat-cmd-name" data-testid="chat-command-name" title={`/${c.name}`}>/{c.name}</span>
            {c.argumentHint !== "" && <span className="chat-cmd-hint">{c.argumentHint}</span>}
            {c.description !== "" && <span className="chat-cmd-desc">{c.description}</span>}
          </span>
          <span className="chat-cmd-kind" data-kind={c.kind} data-testid="chat-command-kind">{KIND_LABEL[c.kind]}</span>
        </li>
      ))}
    </ul>
  );
}
