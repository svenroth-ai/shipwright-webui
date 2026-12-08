/*
 * SegmentedControl — grey track, white active segment, no accent bar
 * (FR-01.38, the shared control of the mobile-app campaign). A radio group:
 * one tab stop, arrow keys move the choice.
 */
import { useRef, type KeyboardEvent, type ReactNode } from "react";

export interface Segment<T extends string> {
  value: T;
  label: ReactNode;
  testId?: string;
}

interface Props<T extends string> {
  options: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name of the group. */
  label: string;
  testId?: string;
  /** "dark": the same control on the anthracite title bar. */
  tone?: "dark";
}

export function SegmentedControl<T extends string>({ options, value, onChange, label, testId, tone }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || options.length === 0) return;
    e.preventDefault();
    const current = options.findIndex((o) => o.value === value);
    const next = (current + step + options.length) % options.length;
    onChange(options[next].value);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={tone ? "sw-seg sw-seg--dark" : "sw-seg"} data-testid={testId} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className="sw-seg-item no-touch-halo"
          data-testid={o.testId}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
