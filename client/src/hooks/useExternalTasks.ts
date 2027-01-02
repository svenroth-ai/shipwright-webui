import { isSwTaskId, SW_CARDS_KEY } from "../lib/swBoard";
import { SW_FOLLOW_POLL_MS, swFollowing } from "./useSwFollow";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import {
  closeTask,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  moveTaskToBacklog,
  renameTask,
  updateTask,
  type ExternalTask,
  type TaskUpdatePatch,
} from "../lib/externalApi";
import { reopenTask } from "../lib/taskReopenApi";
import { hideWakeTasks } from "../lib/wakeTasks";
import { setBoardColumn, type BoardColumn } from "../lib/boardColumnApi";
import { currentMove, noteMove } from "../lib/columnMoveUndo";

const LIST_KEY = ["external-tasks"] as const;
export const detailKey = (taskId: string) => ["external-task", taskId] as const;
/** The card list a task lives in: a 2.0 change is not among the stored tasks. */
const listKeyOf = (taskId: string) => (isSwTaskId(taskId) ? SW_CARDS_KEY : LIST_KEY);

/**
 * List external tasks, optionally filtered by projectId (section 02).
 *
 * Passing `null` or omitting the arg = All Projects. Passing the reserved
 * literal "unassigned" narrows to the synthesized bucket. The query key
 * includes projectId so switching filters produces a fresh fetch without
 * stale overlap.
 */
export function useExternalTasks(args: { projectId?: string | null } = {}) {
  const projectId = args.projectId ?? null;
  return useQuery<ExternalTask[]>({
    queryKey: [...LIST_KEY, projectId] as const,
    queryFn: () => listTasks({ projectId }),
    select: hideWakeTasks, // wake tasks are internal: never a card on the board or a row in a list (FR-01.78)
    refetchInterval: 2_000,
    refetchIntervalInBackground: false,
  });
}

export function useExternalTask(taskId: string | undefined) {
  const qc = useQueryClient();
  return useQuery<ExternalTask>({
    queryKey: taskId ? detailKey(taskId) : ["external-task", "none"],
    queryFn: () => getTask(taskId!),
    enabled: Boolean(taskId),
    // A Shipwright 2.0 change moves without a transcript to announce it.
    // `swPending`: the server has not read the project yet. `swKept`: it shows what it read before.
    refetchInterval: (query) => {
      const seen = query.state.data as { swPending?: boolean; swKept?: boolean; swReading?: boolean; swStopping?: boolean; state?: string } | undefined;
      if (!isSwTaskId(taskId)) return false;
      // Stop, Resume or an answer is on its way (useSwFollow), or a stop waits: the page keeps up with the run.
      if (seen?.swPending || seen?.swReading || seen?.swStopping || swFollowing(qc, taskId ?? "")) return SW_FOLLOW_POLL_MS;
      // A run at work can stop at any moment: the header asks as often as the chat does.
      return seen?.swKept ? 2_000 : seen?.state === "active" ? 3_000 : 10_000;
    },
  });
}

export function useCreateExternalTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createTask,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

export function useCloseExternalTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: closeTask,
    onMutate: (taskId) => void noteMove(taskId),
    onSuccess: (task) => {
      qc.setQueryData(detailKey(task.taskId), task);
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

/**
 * iterate-2026-05-17-move-to-backlog (FR-01.32) — move an In-Progress
 * task back to the Backlog column. Mirrors `useCloseExternalTask`: the
 * `setQueryData(detailKey, …)` write is what flips the TaskDetailHeader
 * state badge in place (AC-5) without a refetch round-trip; the LIST_KEY
 * invalidation relocates the card on the TaskBoard.
 */
export function useMoveTaskToBacklog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: moveTaskToBacklog,
    onMutate: (taskId) => void noteMove(taskId),
    onSuccess: (task) => {
      qc.setQueryData(detailKey(task.taskId), task);
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

/**
 * iterate-2026-05-31-reopen-done-task — re-open a done task back to the
 * Backlog (done → draft, session preserved). Mirrors useMoveTaskToBacklog:
 * the detail-cache write flips the TaskDetailHeader badge in place; the
 * LIST_KEY invalidation relocates the card to the Backlog column.
 */
export function useReopenExternalTask() {
  const qc = useQueryClient();
  return useMutation({
    // Explicit arity — `reopenTask` gained an optional `column` (board-drag-
    // done-reopen). React Query's `MutationFunction` type (v5) declares a 2nd
    // `context` param, so `mutationFn: reopenTask` fails `tsc` (context ≠
    // BoardColumn) and could forward a runtime context as `column`. Wrap so
    // only `taskId` is passed; the ⋯-menu "Reopen" omits the column, so the
    // server defaults to Backlog.
    mutationFn: (taskId: string) => reopenTask(taskId),
    onMutate: (taskId) => void noteMove(taskId),
    onSuccess: (task) => {
      qc.setQueryData(detailKey(task.taskId), task);
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

export function useRenameTask() {
  const qc = useQueryClient();
  return useMutation<ExternalTask, Error, { taskId: string; title: string }>({
    mutationFn: ({ taskId, title }) => renameTask(taskId, title),
    onSuccess: (task) => {
      qc.setQueryData(detailKey(task.taskId), task);
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

/**
 * iterate-2026-05-18-edit-task-dialog — the Edit Task dialog's save
 * mutation. PATCHes the editable fields and, on success, writes the
 * fresh task into the detail cache + invalidates the board list so both
 * the TaskCard and the TaskDetail header reflect the edit without a
 * manual refresh (external review — cache-refresh coverage).
 */
export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation<
    ExternalTask,
    Error,
    { taskId: string; patch: TaskUpdatePatch }
  >({
    mutationFn: ({ taskId, patch }) => updateTask(taskId, patch),
    onSuccess: (task) => {
      qc.setQueryData(detailKey(task.taskId), task);
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

/**
 * iterate-2026-06-17-board-dnd-status-decouple — set the sticky board-column
 * override (drag-and-drop on the board). Race-safe optimistic update: the
 * ~2 s list poll can land mid-mutation, so onMutate cancels in-flight list
 * fetches, snapshots every `["external-tasks", *]` cache, and flips the
 * card's boardColumn in place; onError rolls back; onSettled invalidates.
 * This prevents the visible snap-back the external plan review flagged
 * (HIGH). For a pure column move `state` is never touched — Status ↔ Resume
 * stay decoupled (rule 23). The one exception is `reopen` (a Done card moved
 * OUT of Done — see `moveReopensTask`): that routes to /reopen, which flips
 * state → draft so the card lands UNLOCKED in the dropped column instead of
 * stranded "done" + locked (board-drag-done-reopen). `close` (FR-01.82, a card
 * whose session an assistant started moved INTO Done) routes to /close, which
 * ends its terminal. A Shipwright 2.0 card lives in the query of the 2.0 cards,
 * so its move is shown, rolled back and refreshed there.
 */
export function useSetBoardColumn() {
  const qc = useQueryClient();
  return useMutation<
    ExternalTask,
    Error,
    { taskId: string; column: BoardColumn; reopen?: boolean; close?: boolean },
    { snapshot: Array<[QueryKey, ExternalTask[] | undefined]>; move: number }
  >({
    mutationFn: ({ taskId, column, reopen, close }) =>
      close ? closeTask(taskId) : reopen ? reopenTask(taskId, column) : setBoardColumn(taskId, column),
    onMutate: async ({ taskId, column, reopen, close }) => {
      // before the await: a second move made meanwhile must count as newer
      const move = currentMove(taskId);
      const queryKey = listKeyOf(taskId);
      await qc.cancelQueries({ queryKey });
      const snapshot = qc.getQueriesData<ExternalTask[]>({ queryKey });
      for (const [key, list] of snapshot) {
        if (!list) continue;
        // On reopen, optimistically flip state→draft too so the card un-locks
        // immediately (no "done"-in-In-Progress flash before the round-trip).
        qc.setQueryData<ExternalTask[]>(
          key,
          list.map((t) =>
            t.taskId === taskId
              ? { ...t, boardColumn: column, ...(reopen ? { state: "draft" as const } : close ? { state: "done" as const } : {}) }
              : t,
          ),
        );
      }
      return { snapshot, move };
    },
    // Roll back THIS card's column (and the state it flipped) only, and only if
    // nothing has moved the card since: a newer move stays on screen, as does
    // whatever a list poll refreshed meanwhile.
    onError: (_err, { taskId, column, reopen, close }, ctx) => {
      if (!ctx || currentMove(taskId) !== ctx.move) return;
      ctx.snapshot.forEach(([key, list]) => {
        const before = list?.find((t) => t.taskId === taskId);
        if (!before) return;
        qc.setQueryData<ExternalTask[]>(key, (now) =>
          now?.map((t) =>
            t.taskId === taskId && t.boardColumn === column
              ? { ...t, boardColumn: before.boardColumn, ...(reopen || close ? { state: before.state } : {}) }
              : t,
          ),
        );
      });
    },
    onSuccess: (task) => {
      // A 2.0 card lacks what its task page adds to it: that page reads itself.
      if (isSwTaskId(task.taskId)) void qc.invalidateQueries({ queryKey: detailKey(task.taskId) });
      else qc.setQueryData(detailKey(task.taskId), task);
    },
    onSettled: (_task, _err, { taskId }) => {
      void qc.invalidateQueries({ queryKey: listKeyOf(taskId) });
    },
  });
}

export function useDeleteExternalTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteTask,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}
