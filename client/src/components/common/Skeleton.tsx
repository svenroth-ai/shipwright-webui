/*
 * Skeleton — the loading placeholder of the lists that arrive over the network
 * (board, inbox, triage, projects; FR-01.64). It replaces a blank or a bare
 * "Loading…" line with rows the size of the real ones, so the page does not
 * jump when the data lands. The shimmer is an enhancement under
 * `prefers-reduced-motion: no-preference` (styles/skeleton.css); under reduce the
 * rows are the complete, still loading state.
 *
 * Light blocks everywhere, as in the prototype (g200 to g100 sweep), also where the
 * list will sit on the photo.
 */
export type SkeletonKind = "card" | "line" | "tile";

interface Props {
  rows?: number;
  kind?: SkeletonKind;
  /** Accessible name; the stack announces itself as a busy status region. */
  label?: string;
  /** The words a screen reader gets inside the region; the label when absent. */
  text?: string;
  testId?: string;
  className?: string;
}

export function Skeleton({ rows = 4, kind = "card", label = "Loading", text, testId, className }: Props) {
  return (
    <div
      className={`skel-stack${className ? ` ${className}` : ""}`}
      role="status"
      aria-busy="true"
      aria-label={label}
      data-testid={testId ?? "skeleton"}
    >
      <span className="sr-only">{text ?? label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={`skel skel--${kind}`} aria-hidden="true" />
      ))}
    </div>
  );
}
