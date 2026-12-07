/*
 * Header search (FR-01.38) — one API for every screen: pass `search` to
 * <PageHead>. A magnifier is the right-most header control; the field opens
 * inside the title bar. Typing is debounced; Escape or the close button clears
 * the query and closes, and a pending keystroke can never re-apply it.
 */
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export const SEARCH_DEBOUNCE_MS = 200;

export interface HeaderSearchApi {
  value: string;
  onChange: (next: string) => void;
  /** Accessible name of the field and of the magnifier. */
  label: string;
  placeholder?: string;
  /** testid of the input; the magnifier is `<testId>-toggle`. */
  testId: string;
  /** 0 = apply every keystroke. Default 200ms. */
  debounceMs?: number;
}

export function HeaderSearchField({ api, autoFocus, onClose }: { api: HeaderSearchApi; autoFocus: boolean; onClose: () => void }) {
  const { value, onChange, debounceMs = SEARCH_DEBOUNCE_MS } = api;
  const [text, setText] = useState(value);
  const lastPushed = useRef(value);

  // Mirror an external change (e.g. "clear all filters") back into the box.
  useEffect(() => {
    if (value !== lastPushed.current) {
      lastPushed.current = value;
      setText(value);
    }
  }, [value]);

  // The cleanup cancels a pending push on every keystroke, close and unmount.
  useEffect(() => {
    if (debounceMs === 0 || text === lastPushed.current) return;
    const t = setTimeout(() => {
      lastPushed.current = text;
      onChange(text);
    }, debounceMs);
    return () => clearTimeout(t);
  }, [text, onChange, debounceMs]);

  const close = () => {
    lastPushed.current = "";
    setText("");
    onChange("");
    onClose();
  };

  return (
    <div className="page-head-search" role="search">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => {
          setText(e.target.value);
          if (debounceMs === 0) {
            lastPushed.current = e.target.value;
            onChange(e.target.value);
          }
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
        placeholder={api.placeholder ?? api.label}
        aria-label={api.label}
        data-testid={api.testId}
      />
      <button type="button" className="page-head-search-close no-touch-halo" aria-label="Close search" onClick={close}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
