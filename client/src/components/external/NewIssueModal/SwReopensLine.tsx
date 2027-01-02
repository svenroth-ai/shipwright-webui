/* The one line of "New change" that names the change being re-opened; the reference can be dropped. */
import { X } from "lucide-react";

export function SwReopensLine({ title, onDrop }: { title: string; onDrop: () => void }) {
  return (
    <div className="flex items-center gap-2 text-[13px] text-[var(--ink,#1c1917)]" data-testid="new-issue-reopens">
      <span className="min-w-0 break-words">Re-opens <strong className="font-semibold">{title}</strong></span>
      <button
        type="button"
        onClick={onDrop}
        aria-label="Do not refer to the earlier change"
        title="Do not refer to the earlier change"
        data-testid="new-issue-reopens-drop"
        className="inline-flex shrink-0 items-center justify-center rounded-[6px] p-1 text-[var(--body,#44403c)] hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
