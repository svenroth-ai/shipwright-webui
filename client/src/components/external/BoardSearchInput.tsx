/*
 * BoardSearchInput — free-text filter for the board (title + description).
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * Meant as a FILTER, not a search page: typing narrows the cards live (debounced
 * so a fast typist does not re-filter every keystroke). Esc clears. The visible
 * text is local state; only the settled value is pushed to `useBoardFilters`.
 * An external reset (the "clear filters" affordance) is mirrored back.
 */
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";

export const SEARCH_DEBOUNCE_MS = 200;

interface Props {
  value: string;
  onChange: (next: string) => void;
}

export function BoardSearchInput({ value, onChange }: Props) {
  const [text, setText] = useState(value);
  const lastPushed = useRef(value);

  // Mirror an external change (e.g. "clear all filters") back into the box.
  useEffect(() => {
    if (value !== lastPushed.current) {
      lastPushed.current = value;
      setText(value);
    }
  }, [value]);

  useEffect(() => {
    if (text === lastPushed.current) return;
    const t = setTimeout(() => {
      lastPushed.current = text;
      onChange(text);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, onChange]);

  const clear = () => {
    lastPushed.current = "";
    setText("");
    onChange("");
  };

  return (
    <div
      className="relative inline-flex h-8 items-center rounded-[var(--radius-button)] border-[1.5px] border-[var(--color-border)] text-[var(--color-muted)] focus-within:border-[var(--color-primary)]"
      data-testid="board-search"
    >
      <Search size={14} className="pointer-events-none absolute left-2" aria-hidden />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && text) {
            e.preventDefault();
            clear();
          }
        }}
        placeholder="Filter tasks…"
        aria-label="Filter tasks by title or description"
        data-testid="board-search-input"
        className="h-full w-[150px] bg-transparent pl-7 pr-6 pointer-coarse:pr-[44px] text-[13px] text-[var(--color-text)] outline-none placeholder:text-[var(--color-muted)] pointer-coarse:min-h-[44px] pointer-coarse:text-[16px] [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={clear}
          data-testid="board-search-clear"
          className="no-touch-halo pointer-coarse:right-0 pointer-coarse:flex pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] pointer-coarse:items-center pointer-coarse:justify-center absolute right-1.5 rounded p-0.5 hover:text-[var(--color-text)]"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}
