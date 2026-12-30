/*
 * SwRefreshingLine — one line on a page of a Shipwright 2.0 project while the
 * server serves what it kept and its first fresh read has not ended. Same words
 * and style as the task's info panel.
 */
import { useSwFreshness } from "../../hooks/useSwFreshness";

export function SwRefreshingLine({
  projectId,
  documents = false,
  className = "mb-3",
}: {
  /** Null or absent: any project of the page. */
  projectId?: string | null;
  /** The page also shows the project's documents (Ship's Log). */
  documents?: boolean;
  className?: string;
}) {
  const freshness = useSwFreshness();
  const ids = [...(freshness?.status ?? []), ...(documents ? (freshness?.documents ?? []) : [])];
  if (!(projectId ? ids.includes(projectId) : ids.length > 0)) return null;
  return (
    <p className={`env-empty sw-refreshing ${className}`} role="status" data-testid="sw-refreshing">
      Showing the last known values.
    </p>
  );
}
