/*
 * PageBack — the back arrow of a pushed phone screen, drawn left of the title.
 * Also the assistant page's back control. Steps back in the history when
 * the screen was opened from its parent (`state.from`), otherwise replaces the
 * current entry with the parent, so Back never bounces between the two.
 */
import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

export interface PageBackTarget {
  /** Parent screen. */
  to: string;
  /** Accessible name, e.g. "Back to Settings". */
  label: string;
  testId?: string;
}

export function PageBack({ to, label, testId = "page-back" }: PageBackTarget) {
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testId}
      onClick={() => (from === to ? navigate(-1) : navigate(to, { replace: true }))}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-button,8px)] bg-white/[0.13] text-white hover:bg-white/[0.24] pointer-coarse:h-11 pointer-coarse:w-11"
    >
      <ArrowLeft size={16} aria-hidden="true" />
    </button>
  );
}
