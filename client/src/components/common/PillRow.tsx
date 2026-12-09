/*
 * PillRow — the row of toggle pills with a count above a list (FR-01.38): one
 * scrolling line on a phone (light pills), a wrapping line of dark pills on the
 * photo otherwise. Shared by the Inbox filters and Triage (styles/row-card.css).
 */
import type { ReactNode } from "react";

export interface Pill<T extends string> {
  id: T;
  label: string;
  /** A neutral dash stands for a count that is not known yet. */
  count: number | null;
}

interface Props<T extends string> {
  pills: readonly Pill<T>[];
  active: T;
  /** For rows where more than one pill can be on; replaces `active`. */
  isPressed?: (id: T) => boolean;
  onPress: (id: T) => void;
  label: string;
  testId: string;
  pillTestId: (id: T) => string;
  className?: string;
  pillClassName?: string;
  /** Notices after the pills (not toggles). */
  children?: ReactNode;
}

export function PillRow<T extends string>({ pills, active, isPressed, onPress, label, testId, pillTestId, className, pillClassName, children }: Props<T>) {
  return (
    <div className={`toggle-pills${className ? ` ${className}` : ""}`} role="group" aria-label={label} data-testid={testId}>
      {pills.map((p) => (
        <button
          key={p.id}
          type="button"
          className={`toggle-pill${pillClassName ? ` ${pillClassName}` : ""}`}
          aria-pressed={isPressed ? isPressed(p.id) : active === p.id}
          onClick={() => onPress(p.id)}
          data-testid={pillTestId(p.id)}
        >
          <b className="toggle-pill-count">{p.count ?? "–"}</b> <span>{p.label}</span>
        </button>
      ))}
      {children}
    </div>
  );
}
