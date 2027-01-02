/* A saved 2.0 draft shows the "New change" line too: its stale reference can be dropped and saved. */
import { useWithSwCards } from "../../hooks/useSwCards";
import type { ExternalTask } from "../../lib/externalApi";
import { swReopens } from "../../lib/swBoard";
import { SwReopensLine } from "./NewIssueModal/SwReopensLine";

export function SwDraftReopensLine({ task, onDrop }: { task: ExternalTask; onDrop: () => void }) {
  const cards = useWithSwCards(undefined);
  const earlier = swReopens(task);
  if (!earlier) return null;
  const title = cards.find((c) => c.taskId === `sw:${task.projectId}:${earlier.id}`)?.title ?? earlier.title;
  return <SwReopensLine title={title} onDrop={onDrop} />;
}
