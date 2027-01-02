/*
 * What the board does with a Shipwright 2.0 card: its menu entries and its drag.
 *
 * Nothing here writes a column for a change. A 2.0 change stands where the
 * core's status puts it; a drag either runs an action that exists (and the card
 * moves when the status says so) or the card stays and a notice says why.
 */
import { useNavigate } from "react-router-dom";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";

import type { SwCardMenuEntries } from "../components/external/taskCardMenuModel";
import { resolveBoardColumn, type BoardColumn } from "../lib/boardColumnApi";
import type { ExternalTask } from "../lib/externalApi";
import { isSwChangeCard, swResumable, swStopId, swStoppable } from "../lib/swBoard";
import { continueSwChange, startSwDraft, stopSwRun } from "../lib/swStart";
import { isNeverStarted } from "../lib/taskEditability";
import { showNotice } from "../lib/undoToast";
import { useProjects } from "./useProjects";
import { useSettings } from "./useSettings";

export const SW_NOT_MOVED = "Not moved. The column follows the status from Shipwright 2.0.";
const FAILED_MS = 12_000;
const WRITE_KEY = ["sw-card-write"];

export type SwWriteKind = "resume" | "stop" | "start";
interface SwWrite {
  taskId: string;
  kind: SwWriteKind;
  write: () => Promise<string | void>;
}

const changeOf = (task: ExternalTask): string => task.taskId.split(":")[2];

/** The write that runs for this card now, whoever asked for it (menu or drag). */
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
        queryClient.invalidateQueries({ queryKey: ["external-tasks-sw-cards"] }),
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
      ? () => run(task, "resume", () => continueSwChange(task.projectId, changeOf(task), swStopId(task)))
      : undefined,
    onStop: swStoppable(task) || pending === "stop"
      ? () => run(task, "stop", () => stopSwRun(task.projectId, changeOf(task)))
      : undefined,
  };
}

/**
 * The board's drop of a card. True: handled here, the 1.0 column move must not
 * run. The task view setting alone decides, as on the page of a 2.0 change
 * (SwChatPlace), whatever the runtime. In chat view a drop of a change does
 * nothing (2.0 stores no column) and a saved 2.0 draft keeps the 1.0 column
 * move. In terminal view a drop stops a run or starts a draft, or nothing.
 */
export function useSwCardMove(): (task: ExternalTask, target: BoardColumn) => boolean {
  const { data: settings } = useSettings();
  const { data: projects } = useProjects();
  const run = useSwWrite();
  return (task, target) => {
    const change = isSwChangeCard(task);
    const swDraft =
      task.actionId === "new-iterate" && isNeverStarted(task) &&
      projects?.find((p) => p.id === task.projectId)?.settings?.shipwrightVersion === "2.0";
    if (!change && !swDraft) return false;
    const chat = settings?.taskView === "chat";
    if (swDraft && chat) return false;
    // Until the setting is known, nothing is started or stopped.
    const terminal = settings !== undefined && !chat;
    if (change && terminal && target === "backlog" && swStoppable(task)) {
      run(task, "stop", () => stopSwRun(task.projectId, changeOf(task)));
    } else if (swDraft && terminal && target === "in_progress" && resolveBoardColumn(task) === "backlog") {
      run(task, "start", async () => void (await startSwDraft(task.projectId, task.taskId)));
    } else {
      showNotice(SW_NOT_MOVED);
    }
    return true;
  };
}
