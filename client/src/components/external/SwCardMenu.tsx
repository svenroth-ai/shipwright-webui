/*
 * The card menu of a Shipwright 2.0 change: TaskCardMenu with the entries the
 * change offers now, and the "Move to…" of every card.
 */
import { useSwCardActions, useSwColumnTrigger } from "../../hooks/useSwCardActions";
import { resolveBoardColumn } from "../../lib/boardColumnApi";
import type { ExternalTask } from "../../lib/externalApi";
import { TaskCardMenu } from "./TaskCardMenu";
import { useDoneGuard } from "./useDoneGuard";

const NEVER = () => {};

export function SwCardMenu({ task }: { task: ExternalTask }) {
  const sw = useSwCardActions(task);
  // The menu moves a card as a drag does (TaskBoardColumns).
  const done = useDoneGuard();
  const triggerSw = useSwColumnTrigger();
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
      currentColumn={resolveBoardColumn(task)}
      onMoveColumn={(column) => {
        done.move(task, column);
        triggerSw(task, column);
      }}
    />
  );
}
