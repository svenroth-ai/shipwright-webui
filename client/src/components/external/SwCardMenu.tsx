/*
 * The card menu of a Shipwright 2.0 change: TaskCardMenu with the entries the
 * change offers now.
 */
import { useSwCardActions } from "../../hooks/useSwCardActions";
import type { ExternalTask } from "../../lib/externalApi";
import { TaskCardMenu } from "./TaskCardMenu";

const NEVER = () => {};

export function SwCardMenu({ task }: { task: ExternalTask }) {
  const sw = useSwCardActions(task);
  return (
    <TaskCardMenu
      sw={sw}
      taskId={task.taskId}
      title={task.title}
      // The 1.0 entries are not drawn for a 2.0 change.
      canMoveToBacklog={false}
      isDone={false}
      onEdit={NEVER}
      onBacklog={NEVER}
      onReopen={NEVER}
      onClose={NEVER}
      onDelete={NEVER}
    />
  );
}
