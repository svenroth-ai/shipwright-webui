/*
 * SwRefreshingLine — one line on a page of a Shipwright 2.0 project while the
 * server serves a result it has not been able to confirm: kept from before its
 * start, or older than a read that failed. Same words and style as the task's
 * info panel.
 */
import { useSwFreshness } from "../../hooks/useSwFreshness";

const KEPT = "Showing the last known values.";

export function SwRefreshingLine({
  projectId,
  documents = false,
  grade = false,
  className = "mb-3",
}: {
  /** Null or absent: any project of the page. */
  projectId?: string | null;
  /** The page shows the project's documents (Ship's Log). */
  documents?: boolean;
  /** The page shows the project's grade (Board). */
  grade?: boolean;
  className?: string;
}) {
  const freshness = useSwFreshness(projectId);
  const ids = [
    ...(freshness?.status ?? []),
    ...(documents ? (freshness?.documents ?? []) : []),
    ...(grade ? (freshness?.grade ?? []) : []),
  ];
  if (!(projectId ? ids.includes(projectId) : ids.length > 0)) return null;
  return <SwKeptLine className={className} />;
}

/** The line itself, where the page already knows that it shows kept values. */
export function SwKeptLine({ className = "mb-3" }: { className?: string }) {
  return (
    <p className={`env-empty sw-refreshing ${className}`} role="status" data-testid="sw-refreshing">
      {KEPT}
    </p>
  );
}

/** The same words in a title bar, where appearing and going moves no row. */
export function SwKeptNote() {
  return (
    <span className="env-empty caption ml-2 inline-block align-middle" role="status" data-testid="sw-refreshing">
      {KEPT}
    </span>
  );
}
