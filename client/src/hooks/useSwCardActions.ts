/*
 * What the board does with a Shipwright 2.0 card: its menu entries, and what a
 * drop into a column sets off. The column is moved by the board's one move path.
 */
import { useNavigate } from "react-router-dom";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";

import type { SwCardMenuEntries } from "../components/external/taskCardMenuModel";
import type { BoardColumn } from "../lib/boardColumnApi";
import type { ExternalTask } from "../lib/externalApi";
import { isSwChangeCard, SW_CARDS_KEY, swNoStop, swReopenable, swResumable, swStopId, swStoppable } from "../lib/swBoard";
import { requestSwReopen } from "../lib/swReopen";
import { SW_COLUMN_TRIGGERS, type SwColumnTriggers } from "../lib/swColumnTriggers";
import { continueSwChange, stopSwRun } from "../lib/swStart";
import { showNotice } from "../lib/undoToast";

const FAILED_MS = 12_000;
const WRITE_KEY = ["sw-card-write"];

export type SwWriteKind = "resume" | "stop";
interface SwWrite {
  taskId: string;
  kind: SwWriteKind;
  write: () => Promise<string | void>;
}

const changeOf = (task: ExternalTask): string => task.taskId.split(":")[2];
/** Passed on only where the card was drawn without a stop. */
const noStopShown = (task: ExternalTask): [] | [true] => (swNoStop(task) ? [true] : []);

/** The write that runs for this card now, whoever asked for it (menu or drop). */
export function useSwPending(taskId: string): SwWriteKind | undefined {
  const running = useMutationState({
    filters: { mutationKey: WRITE_KEY, status: "pending" },
    select: (m) => m.state.variables as SwWrite,
  });
  return running.find((w) => w.taskId === taskId)?.kind;
}

/** Runs one write per card; what `sw` says, or why it failed, goes into a notice. */
function useSwWrite() {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    mutationKey: WRITE_KEY,
    // All of it in here: it must finish although the card or the board is gone.
    mutationFn: async ({ write }: SwWrite) => {
      try {
        const said = await write();
        if (said) showNotice(said);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : String(err), { duration: FAILED_MS });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SW_CARDS_KEY }),
        queryClient.invalidateQueries({ queryKey: ["external-tasks"] }),
      ]);
    },
  });
  return (task: ExternalTask, kind: SwWriteKind, write: SwWrite["write"]) => {
    const taken = queryClient.isMutating({
      mutationKey: WRITE_KEY,
      predicate: (m) => (m.state.variables as SwWrite | undefined)?.taskId === task.taskId,
    });
    if (!taken) mutate({ taskId: task.taskId, kind, write });
  };
}

export function useSwCardActions(task: ExternalTask): SwCardMenuEntries {
  const navigate = useNavigate();
  const run = useSwWrite();
  const pending = useSwPending(task.taskId);
  return {
    pending,
    onOpen: () => navigate(`/tasks/${task.taskId}`),
    onResume: swResumable(task) || pending === "resume"
      ? () => run(task, "resume", () => continueSwChange(task.projectId, changeOf(task), swStopId(task), ...noStopShown(task)))
      : undefined,
    onStop: swStoppable(task) || pending === "stop"
      ? () => run(task, "stop", () => stopSwRun(task.projectId, changeOf(task)))
      : undefined,
    onReopen: swReopenable(task)
      ? () => requestSwReopen({ projectId: task.projectId, changeId: changeOf(task), title: task.title })
      : undefined,
  };
}

/**
 * What a drop of a 2.0 change card sets off beyond its column, by the trigger
 * table (`lib/swColumnTriggers`). The column itself moves as for every card.
 */
export function useSwColumnTrigger(
  triggers: SwColumnTriggers = SW_COLUMN_TRIGGERS,
): (task: ExternalTask, target: BoardColumn) => void {
  const run = useSwWrite();
  return (task, target) => {
    const action = triggers[target];
    if (!action || !isSwChangeCard(task)) return;
    // An action runs only where the card would offer it.
    if (action === "stop" && swStoppable(task)) {
      run(task, "stop", () => stopSwRun(task.projectId, changeOf(task)));
    } else if (action === "resume" && swResumable(task)) {
      run(task, "resume", () => continueSwChange(task.projectId, changeOf(task), swStopId(task), ...noStopShown(task)));
    }
  };
}
