import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchDaemonStatus, postDaemonAction, type DaemonView } from "../../lib/assistantWizardApi";

const daemonKey = ["org-daemon"] as const;
export function useDaemonStatus(enabled = true, initialData?: DaemonView) {
  return useQuery({
    queryKey: daemonKey,
    queryFn: fetchDaemonStatus,
    retry: false,
    enabled,
    initialData,
    refetchInterval: (query) => query.state.data?.transition === undefined ? 10_000 : 1_000,
  });
}

export function daemonStatusLabel(daemon: DaemonView | undefined): string {
  if (daemon?.transition === "starting") return "Starting Leadwright…";
  if (daemon?.transition === "stopping") return "Stopping Leadwright…";
  if (daemon?.startFailed) return "Leadwright could not start.";
  if (daemon?.status === "running") return "Leadwright is running.";
  if (daemon?.status === "stopped") return "Leadwright is stopped.";
  return "Leadwright status could not be confirmed.";
}

export function OrgDaemonControls() {
  const query = useDaemonStatus();
  const cache = useQueryClient();
  const [confirmStop, setConfirmStop] = useState(false);
  const action = useMutation({
    mutationFn: postDaemonAction,
    onSuccess: (daemon) => cache.setQueryData(daemonKey, daemon),
    onSettled: () => void cache.invalidateQueries({ queryKey: daemonKey }),
  });
  const current = query.isError ? undefined : query.data;
  const busy = action.isPending || query.isFetching || current?.transition !== undefined;
  return (
    <section className="org-card" aria-label="Leadwright daemon">
      <p role="status">{query.isPending || action.isPending ? "Checking Leadwright…" : daemonStatusLabel(current)}</p>
      {action.isError && <p role="alert">The request could not be confirmed. Check the status before trying again.</p>}
      <div className="flex flex-wrap gap-2">
        {current?.status === "stopped" && <button className="btn-outline" type="button" disabled={busy} onClick={() => action.mutate("start")}>Start Leadwright</button>}
        {current?.status === "running" && !confirmStop && <button className="btn-outline" type="button" disabled={busy} onClick={() => setConfirmStop(true)}>Stop Leadwright</button>}
        {current?.status === "running" && confirmStop && (
          <div role="group" aria-label="Confirm stopping Leadwright">
            <p>Stopping Leadwright pauses automatic work for every assistant in this organisation.</p>
            <button className="btn-outline" type="button" disabled={busy} onClick={() => { setConfirmStop(false); action.mutate("stop"); }}>Stop for all assistants</button>
            <button className="btn-outline" type="button" onClick={() => setConfirmStop(false)}>Cancel</button>
          </div>
        )}
        {current?.status !== "running" && current?.status !== "stopped" && current?.transition === undefined &&
          <button className="btn-outline" type="button" disabled={busy} onClick={() => void query.refetch()}>Check again</button>}
      </div>
    </section>
  );
}
