/*
 * LaneStrip — one pipeline or campaign as a single line (icon, name, state,
 * progress with its bar, the next action as a button, chevron) that opens its
 * full card on demand (FR-01.38). The line outside the action button toggles;
 * opened, line and body are one card with a close button, and the body is
 * scrolled into view. Styles: styles/board-strips.css.
 */
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type StripSegment = "done" | "running" | "ready" | "failed" | "todo";

interface Props {
  name: string;
  icon?: ReactNode;
  state: ReactNode;
  /** e.g. "1 of 2" */
  progress: string;
  /** One per step, drawn under the line (phone) or after the count (tablet). */
  segments?: StripSegment[];
  /** The button for the next step, beside the toggle (never inside it). */
  action?: ReactNode;
  testId: string;
  children: ReactNode;
  /** Set by a caller that remembers the open state; else the strip keeps it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function LaneStrip({ name, icon, state, progress, segments, action, testId, children, ...controlled }: Props) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlled.open ?? ownOpen;
  const bodyId = useId();
  const Chevron = open ? ChevronDown : ChevronRight;
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const reveal = useRef(false);
  const toggle = (next: boolean) => {
    reveal.current = next;
    setOwnOpen(next);
    controlled.onOpenChange?.(next);
  };
  // only after a tap: a strip restored as open must not move the page
  useEffect(() => {
    if (open && reveal.current) box.current?.scrollIntoView?.({ block: "nearest" });
    reveal.current = false;
  }, [open]);
  return (
    <div className="lane-strip card" data-testid={testId} data-open={open} ref={box}>
      <div className="lane-strip-row">
        <button
          ref={main}
          type="button"
          className="lane-strip-toggle"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => toggle(!open)}
          data-testid={`${testId}-toggle`}
        >
          {icon && <span className="lane-strip-icon" aria-hidden="true">{icon}</span>}
          <span className="lane-strip-name" title={name}>{name}</span>
          <span className="lane-strip-state">{state}</span>
          <span className="lane-strip-progress">{progress}</span>
          {segments?.length ? (
            <span className="lane-strip-seg" aria-hidden="true">
              {segments.map((s, i) => (
                <i key={i} data-s={s} />
              ))}
            </span>
          ) : null}
        </button>
        {action}
        {/* a second way to the same toggle, for pointer and finger only */}
        <button
          type="button"
          className="lane-strip-chevron"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => toggle(!open)}
          data-testid={`${testId}-chevron`}
        >
          <Chevron size={16} />
        </button>
      </div>
      {open && (
        <div id={bodyId} className="lane-strip-body">
          <button
            type="button"
            className="lane-strip-close"
            aria-label={`Close ${name}`}
            data-testid={`${testId}-close`}
            onClick={() => {
              toggle(false);
              main.current?.focus();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
          {children}
        </div>
      )}
    </div>
  );
}
