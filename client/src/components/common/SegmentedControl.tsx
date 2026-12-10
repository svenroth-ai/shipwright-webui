/*
 * SegmentedControl — grey track, white active segment, no accent bar
 * (FR-01.38, the shared control of the mobile-app campaign). A radio group:
 * one tab stop, arrow keys move the choice. `manual`: the arrow keys move only
 * the focus and Enter or Space chooses (for a choice that writes at once).
 */
import { useRef, type KeyboardEvent, type ReactNode } from "react";

export interface Segment<T extends string> {
  value: T;
  label: ReactNode;
  accessibleName?: string;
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
  className?: string;
  manual?: boolean;
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({ options, value, onChange, label, testId, tone, className, manual, disabled }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || disabled || options.length === 0) return;
    e.preventDefault();
    const radios = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const focused = manual ? radios.indexOf(document.activeElement as HTMLButtonElement) : -1;
    const current = focused >= 0 ? focused : options.findIndex((o) => o.value === value);
    const next = (current + step + options.length) % options.length;
    if (!manual) onChange(options[next].value);
    radios[next]?.focus();
  };

  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={["sw-seg", tone && "sw-seg--dark", className].filter(Boolean).join(" ")} data-testid={testId} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.accessibleName}
          tabIndex={o.value === value ? 0 : -1}
          className="sw-seg-item no-touch-halo"
          data-testid={o.testId}
          // aria-disabled, not disabled: a disabled button drops the focus while its choice is being saved.
          aria-disabled={disabled || undefined}
          onClick={() => {
            if (!disabled) onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
