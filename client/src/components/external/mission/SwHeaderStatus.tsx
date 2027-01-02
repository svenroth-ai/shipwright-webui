/*
 * SwHeaderStatus — what the header of a Shipwright 2.0 change says below itself: that "Stop run" was asked and takes
 * effect when the running step ends, or why the change could not be read, with "Read again".
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { detailKey } from "../../../hooks/useExternalTasks";
import { contextKey } from "../../../hooks/useMissionContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { swChatKey } from "../../../lib/swChatApi";
import { swReadError, swReading, swStopping, swStoppingNow, swUnavailable } from "../../../lib/swBoard";
import { readSwChange } from "../../../lib/swStart";

export const SW_STOP_REQUESTED = "Stop requested. It takes effect when the running step ends.";
export const SW_STOPPING_STEP = "Stopping the running step.";

const LINE = "flex flex-wrap items-center gap-2 rounded px-2 py-1 text-[12px] shadow bg-[var(--color-surface,#ffffff)] text-[var(--color-text,#1a1a1a)]";

interface Props {
  task: ExternalTask;
  /** "Stop run" is being sent from this page. */
  stopSent: boolean;
  onError: (error: string | null) => void;
}

export function SwHeaderStatus({ task, stopSent, onError }: Props) {
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const unread = swUnavailable(task);
  const reading = sending || swReading(task);
  const failed = swReadError(task);
  const stopping = stopSent || swStopping(task);
  if (!unread && !stopping) return null;

  const readAgain = async () => {
    onError(null);
    setSending(true);
    try {
      await readSwChange(task.projectId, task.taskId.split(":")[2]);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
    await Promise.all([detailKey(task.taskId), contextKey(task.taskId), swChatKey(task.taskId)].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    setSending(false);
  };

  return (
    <div className="flex w-full flex-col items-start gap-1 px-3 py-1 md:px-[22px]">
      {stopping && (
        <p className={`${LINE} m-0`} role="status" data-testid="task-detail-stop-requested">{swStoppingNow(task) ? SW_STOPPING_STEP : SW_STOP_REQUESTED}</p>
      )}
      {unread && (
        <div className={LINE} data-testid="task-detail-sw-unread">
          <span className="min-w-0 break-words" role="status">Shipwright 2.0 status could not be read: {unread}</span>
          <button
            type="button"
            onClick={() => void readAgain()}
            disabled={reading}
            className="min-h-11 shrink-0 rounded-[var(--radius-button,8px)] border border-[var(--color-border,#e0dbd4)] px-3 font-semibold md:min-h-8"
            data-testid="task-detail-sw-read-again"
          >
            {reading ? "Reading…" : "Read again"}
          </button>
          {failed && !reading && <span className="w-full break-words text-err" role="alert">{failed}</span>}
        </div>
      )}
    </div>
  );
}
