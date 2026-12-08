/*
 * LaneStrip — one pipeline or campaign as a single line (name, state, progress
 * with its bar, next step) that opens its full card on demand (FR-01.38). The whole line is
 * the button; opened, line and body are one card with a close button, and the
 * body is scrolled into view. Styles: styles/board.css, styles/board-desk.css.
 */
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type StripSegment = "done" | "running" | "ready" | "failed" | "todo";

interface Props {
  name: string;
  state: ReactNode;
  /** e.g. "1 of 2" */
  progress: string;
  /** One per step, drawn under the line (phone) or after the count (tablet). */
  segments?: StripSegment[];
  /** Short text of the next step; empty when there is none. */
  next?: string;
  testId: string;
  children: ReactNode;
  /** Set by a caller that remembers the open state; else the strip keeps it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function LaneStrip({ name, state, progress, segments, next, testId, children, ...controlled }: Props) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlled.open ?? ownOpen;
  const bodyId = useId();
  const Chevron = open ? ChevronDown : ChevronRight;
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLButtonElement>(null);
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
      <button
        ref={row}
        type="button"
        className="lane-strip-row card"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={() => toggle(!open)}
        data-testid={`${testId}-toggle`}
      >
        <Chevron size={16} aria-hidden="true" className="lane-strip-chevron" />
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
        {next ? <span className="lane-strip-next">{next}</span> : null}
      </button>
      {open && (
        <div id={bodyId} className="lane-strip-body">
          <button
            type="button"
            className="lane-strip-close"
            aria-label={`Close ${name}`}
            data-testid={`${testId}-close`}
            onClick={() => {
              toggle(false);
              row.current?.focus();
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
