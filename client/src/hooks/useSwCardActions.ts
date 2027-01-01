/*
 * What the board does with a Shipwright 2.0 card: its menu entries and its drag.
 *
 * Nothing here writes a column. A 2.0 change stands where the core's status puts
 * it; a drag either runs an action that exists (and the card moves when the
 * status says so) or the card stays and a notice says why.
 */
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import type { SwCardMenuEntries } from "../components/external/taskCardMenuModel";
import { resolveBoardColumn, type BoardColumn } from "../lib/boardColumnApi";
import type { ExternalTask } from "../lib/externalApi";
import { isSwChangeCard, swResumable, swStoppable } from "../lib/swBoard";
import { continueSwChange, startSwDraft, stopSwRun } from "../lib/swStart";
import { taskUsesChat } from "../lib/taskViewMode";
import { isNeverStarted } from "../lib/taskEditability";
import { showNotice } from "../lib/undoToast";
import { useProjects } from "./useProjects";
import { useSettings } from "./useSettings";

export const SW_NOT_MOVED = "Not moved. The column follows the status from Shipwright 2.0.";
const FAILED_MS = 12_000;

const changeOf = (task: ExternalTask): string => task.taskId.split(":")[2];

/** Runs one write; what `sw` says, or why it failed, goes into a notice. */
function useSwWrite() {
  const queryClient = useQueryClient();
  return async (write: () => Promise<string | void>) => {
    try {
      const said = await write();
      if (said) showNotice(said);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err), { duration: FAILED_MS });
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["external-tasks-sw-cards"] }),
      queryClient.invalidateQueries({ queryKey: ["external-tasks"] }),
    ]);
  };
}

export function useSwCardActions(task: ExternalTask): SwCardMenuEntries {
  const navigate = useNavigate();
  const write = useSwWrite();
  return {
    onOpen: () => navigate(`/tasks/${task.taskId}`),
    onResume: swResumable(task) ? () => void write(() => continueSwChange(task.projectId, changeOf(task))) : undefined,
    onStop: swStoppable(task) ? () => void write(() => stopSwRun(task.projectId, changeOf(task))) : undefined,
  };
}

/**
 * The board's drop of a card. True: handled here, the 1.0 column move must not
 * run. In chat view a 1.0 drag only stores a column, which a 2.0 change does not
 * have, so nothing happens; in terminal view it stops a run or starts a saved
 * 2.0 draft.
 */
export function useSwCardMove(): (task: ExternalTask, target: BoardColumn) => boolean {
  const { data: settings } = useSettings();
  const { data: projects } = useProjects();
  const write = useSwWrite();
  return (task, target) => {
    // Until the setting is known, nothing is started or stopped.
    const terminal = settings !== undefined && !taskUsesChat(settings.taskView, task);
    if (isSwChangeCard(task)) {
      if (terminal && target === "backlog" && swStoppable(task)) {
        void write(() => stopSwRun(task.projectId, changeOf(task)));
      } else {
        showNotice(SW_NOT_MOVED);
      }
      return true;
    }
    const swDraft =
      task.actionId === "new-iterate" && isNeverStarted(task) &&
      projects?.find((p) => p.id === task.projectId)?.settings?.shipwrightVersion === "2.0";
    if (!swDraft || !terminal || target !== "in_progress" || resolveBoardColumn(task) !== "backlog") return false;
    void write(async () => void (await startSwDraft(task.projectId, task.taskId)));
    return true;
  };
}
