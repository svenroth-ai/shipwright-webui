/*
 * SwResumeCTA — the header's Resume for a Shipwright 2.0 change. No session and
 * no terminal stand behind it: the server continues the run through `sw`.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Terminal as TerminalIcon } from "lucide-react";

import { detailKey } from "../../../hooks/useExternalTasks";
import { contextKey } from "../../../hooks/useMissionContext";
import { followSwChange } from "../../../hooks/useSwFollow";
import { useShownSwStopId } from "../../../hooks/useShownSwStopId";
import { swNoStop } from "../../../lib/swBoard";
import { continueSwChange } from "../../../lib/swStart";
import type { ResumeCTAProps } from "./ResumeCTA";

/** `className`: the look of the header's Resume, given by ResumeCTA. */
export function SwResumeCTA({ task, onError, iconOnly = false, className }: ResumeCTAProps & { className: string }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const change = task.taskId.split(":")[2];
  const stopId = useShownSwStopId(task.taskId);

  const resume = async () => {
    onError(null);
    setBusy(true);
    // The server answers before the run shows: the page reads on until it does.
    followSwChange(queryClient, task.taskId);
    try {
      await continueSwChange(task.projectId, change, stopId, ...(swNoStop(task) ? ([true] as const) : []));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      followSwChange(queryClient, task.taskId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: detailKey(task.taskId) }),
        queryClient.invalidateQueries({ queryKey: contextKey(task.taskId) }),
      ]);
      setBusy(false);
    }
  };

  const label = busy ? "Preparing…" : "Resume";
  return (
    <button
      type="button"
      onClick={() => void resume()}
      disabled={busy}
      className={className}
      data-testid="cta-sw-resume"
      data-tone="primary"
      aria-label={label}
    >
      <TerminalIcon size={14} />
      {!iconOnly && label}
    </button>
  );
}
