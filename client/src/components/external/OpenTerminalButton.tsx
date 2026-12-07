/*
 * OpenTerminalButton — what stands in for Launch / Resume while a task's
 * assistant-started session runs (FR-01.82). Navigates only; types nothing.
 */
import { Terminal as TerminalIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { buildTaskTerminalDeepLink } from "../../lib/taskDeepLink";

interface Props {
  taskId: string;
  /** List-row look. */
  compact?: boolean;
  /** Narrow detail header, like Resume there. */
  iconOnly?: boolean;
}

export function OpenTerminalButton({ taskId, compact = false, iconOnly = false }: Props) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        navigate(buildTaskTerminalDeepLink(taskId));
      }}
      // The card and the list row act on Enter / Space themselves.
      onKeyDown={(ev) => ev.stopPropagation()}
      aria-label={iconOnly ? "Open terminal" : undefined}
      className={
        "inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-button)] text-[12px] " +
        (compact
          ? "px-1.5 py-0.5 font-medium text-[var(--color-muted)] hover:bg-[var(--color-muted-bg)] hover:text-[var(--color-text)]"
          : "bg-[var(--color-primary)] px-2.5 py-1 font-semibold text-white hover:bg-[var(--color-primary-hover)]")
      }
      data-testid="open-work-terminal"
    >
      <TerminalIcon size={compact ? 12 : 14} aria-hidden="true" />
      {!iconOnly && "Open terminal"}
    </button>
  );
}
