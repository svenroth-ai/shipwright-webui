/* SwUnreadLine — the card of a Shipwright 2.0 change says on a line of its own why the change could not be read. */
import type { ExternalTask } from "../../lib/externalApi";
import { swUnavailable } from "../../lib/swBoard";

export function SwUnreadLine({ task }: { task: ExternalTask }) {
  const why = swUnavailable(task);
  if (!why) return null;
  return (
    <p className="mt-2 line-clamp-3 break-words text-[12px] text-err" data-testid={`task-card-sw-unread-${task.taskId}`} title={why}>
      Shipwright 2.0 status could not be read: {why}
    </p>
  );
}
