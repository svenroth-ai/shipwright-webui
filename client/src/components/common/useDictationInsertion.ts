import { useLayoutEffect, useRef } from "react";

/** Insert after the captured selection, or append if the user edited the field meanwhile. */
export function useDictationInsertion<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, setValue: (text: string) => void, limit: number | undefined, singleLine = false) {
  const field = useRef<T>(null);
  const selection = useRef<{ value: string; end: number } | null>(null);
  const nextCaret = useRef<{ value: string; end: number } | null>(null);
  useLayoutEffect(() => {
    const caret = nextCaret.current;
    if (caret && field.current?.value === caret.value) field.current.setSelectionRange(caret.end, caret.end);
    nextCaret.current = null;
  }, [value]);
  const remember = () => {
    const el = field.current;
    if (el) selection.current = { value: el.value, end: el.selectionEnd ?? el.value.length };
  };
  const insert = (spoken: string) => {
    const el = field.current;
    if (!el) return;
    const current = el.value;
    const position = selection.current?.value === current ? selection.current.end : current.length;
    const before = current.slice(0, position);
    const after = current.slice(position);
    const words = singleLine ? spoken.trim().replace(/\s+/g, " ") : spoken.trim();
    const inserted = (before && !/\s$/.test(before) ? " " : "") + words + (after && !/^\s/.test(after) ? " " : "");
    const next = before + inserted + after;
    if (limit !== undefined && next.length > limit) throw new Error("This field would be too long. Shorten it and retry the recording.");
    nextCaret.current = { value: next, end: position + inserted.length };
    setValue(next);
    return next;
  };
  return { field, remember, insert };
}
