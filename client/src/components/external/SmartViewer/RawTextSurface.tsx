/*
 * RawTextSurface — the plain-text surface of the editor dialog (FR-01.81).
 * No spell check, autocorrect or capitalisation: a phone keyboard must not
 * rewrite a YAML header or a command on its own. No font ligatures either:
 * `---`, `<!--` and `--week` must read as the characters they are.
 */
import type { Ref } from "react";

interface Props {
  id?: string;
  textareaRef?: Ref<HTMLTextAreaElement>;
  rows?: number;
  placeholder?: string;
  value: string;
  readOnly: boolean;
  label: string;
  onChange: (value: string) => void;
}

export function RawTextSurface({ value, readOnly, label, onChange, id, textareaRef, rows, placeholder }: Props) {
  return (
    <textarea
      id={id}
      ref={textareaRef}
      rows={rows}
      placeholder={placeholder}
      value={value}
      readOnly={readOnly}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      spellCheck={false}
      autoCorrect="off"
      autoCapitalize="off"
      autoComplete="off"
      data-testid="md-editor-raw"
      style={{ fontVariantLigatures: "none", fontFeatureSettings: '"liga" 0, "calt" 0' }}
      className={rows ? "org-control w-full resize-y pointer-coarse:text-base" : "h-full min-h-[200px] w-full resize-none rounded-[6px] border border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#ffffff)] p-3 font-mono text-[12px] leading-[1.55] text-[var(--color-text,#1a1a1a)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary,#6b5e56)] pointer-coarse:text-base"}
    />
  );
}
