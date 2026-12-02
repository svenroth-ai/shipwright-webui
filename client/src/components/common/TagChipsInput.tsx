/*
 * TagChipsInput — free-form tags as removable chips, with suggestions.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Controlled on the SAME comma-separated string both task forms already keep
 * (`tagsRaw` / `leadTagsRaw`): everything before the last comma is a committed
 * chip, the text after it is the draft being typed. That keeps the forms'
 * state, submit parsing and tests unchanged — the form parses the whole string
 * on save, so a half-typed draft is never lost.
 *
 * Commit on comma / Enter / blur; Backspace on an empty draft removes the last
 * chip; Enter with an empty draft still submits the form. Suggestions use a
 * native <datalist> (keyboard + screen-reader friendly, zero extra deps).
 */
import { useId } from "react";
import { X } from "lucide-react";

export const MAX_TAG_LENGTH = 40;

/** Split the controlled string into committed chips + the draft after the last comma. */
export function splitTagsRaw(raw: string): { chips: string[]; draft: string } {
  const parts = raw.split(",");
  // The space after a separating comma ("a, b") is formatting, not input — keep
  // it out of the draft or it would multiply on every keystroke and make an
  // empty draft look non-empty (Backspace would never remove the last chip).
  const draft = (parts.pop() ?? "").trimStart();
  const chips: string[] = [];
  for (const p of parts) {
    const t = p.trim();
    if (t && !chips.includes(t)) chips.push(t);
  }
  return { chips, draft };
}

const chipsToRaw = (chips: string[]) => chips.map((c) => `${c}, `).join("");

interface Props {
  value: string;
  onChange: (raw: string) => void;
  suggestions?: string[];
  testId: string;
  placeholder?: string;
  className?: string;
}

export function TagChipsInput({ value, onChange, suggestions = [], testId, placeholder, className }: Props) {
  const listId = useId();
  const { chips, draft } = splitTagsRaw(value);
  const commit = () => {
    const t = draft.trim().slice(0, MAX_TAG_LENGTH);
    if (!t) return;
    onChange(chipsToRaw(chips.includes(t) ? chips : [...chips, t]));
  };
  const open = suggestions.filter((s) => !chips.includes(s));

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--surface-form-line,#847a75)] bg-white px-2 py-1.5 focus-within:border-[var(--color-primary,#6b5e56)] ${className ?? ""}`}
      data-testid={`${testId}-chips`}
    >
      {chips.map((c) => (
        <span
          key={c}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-form-sunken,#e4dfda)] py-0.5 pl-2 pr-1 text-[12px] text-[var(--ink,#1c1917)]"
          data-testid="tag-chip"
        >
          {c}
          <button
            type="button"
            aria-label={`Remove tag ${c}`}
            className="rounded-full p-0.5 hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)]"
            onClick={() => onChange(chipsToRaw(chips.filter((x) => x !== c)) + draft)}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        type="text"
        list={open.length > 0 ? listId : undefined}
        value={draft}
        placeholder={chips.length === 0 ? placeholder : undefined}
        data-testid={testId}
        className="min-w-[96px] flex-1 bg-transparent px-1 py-0.5 text-[13px] pointer-coarse:text-[16px] outline-none"
        onChange={(e) => onChange(chipsToRaw(chips) + e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft.trim()) {
            e.preventDefault(); // commit the chip; do NOT submit the form
            commit();
          } else if (e.key === "Backspace" && draft === "" && chips.length > 0) {
            onChange(chipsToRaw(chips.slice(0, -1)));
          }
        }}
      />
      {open.length > 0 && (
        <datalist id={listId}>
          {open.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
}
