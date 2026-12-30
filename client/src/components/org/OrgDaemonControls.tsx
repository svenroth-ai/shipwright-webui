import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { DAEMON_STATUS_QUERY_KEY, fetchDaemonStatus, postDaemonAction, type DaemonView } from "../../lib/assistantWizardApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { Sheet } from "./assistant/assistantBits";

export function useDaemonStatus(enabled = true, initialData?: DaemonView) {
  return useQuery({
    queryKey: DAEMON_STATUS_QUERY_KEY,
    queryFn: ({ signal }) => fetchDaemonStatus(signal),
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

export function OrgDaemonControls({ compact = false }: { compact?: boolean } = {}) {
  const query = useDaemonStatus();
  const cache = useQueryClient();
  const [confirmStop, setConfirmStop] = useState(false);
  const [manage, setManage] = useState(false);
  const action = useMutation({
    mutationFn: postDaemonAction,
    onSuccess: (daemon) => cache.setQueryData(DAEMON_STATUS_QUERY_KEY, daemon),
    onSettled: () => void cache.invalidateQueries({ queryKey: DAEMON_STATUS_QUERY_KEY }),
  });
  const current = query.isError ? undefined : query.data;
  const running = current?.status === "running";
  useEffect(() => { if (!running) setConfirmStop(false); }, [running]);
  const busy = action.isPending || query.isFetching || current?.transition !== undefined;
  const controls = <>
      <div className="org-row">
        <div className="org-row-main" role="status">{query.isPending || action.isPending ? "Checking Leadwright…" : daemonStatusLabel(current)}</div>
        {current?.status === "stopped" && <button className="btn-outline btn-row-level" type="button" disabled={busy} onClick={() => action.mutate("start")}>Start Leadwright</button>}
        {running && <button className="btn-outline btn-row-level" type="button" disabled={busy} onClick={() => setConfirmStop(true)}>Stop Leadwright</button>}
        {current?.status !== "running" && current?.status !== "stopped" && current?.transition === undefined &&
          <button className="btn-outline btn-row-level" type="button" disabled={busy} onClick={() => void query.refetch()}>Check again</button>}
      </div>
      {action.isError && <p role="alert" className="org-row">The request could not be confirmed. Check the status before trying again.</p>}
      <ConfirmDialog leadwright open={confirmStop && running} title="Stop Leadwright?"
        text="Stopping Leadwright pauses automatic work for every assistant in this organisation."
        keepLabel="Cancel" confirmLabel="Stop for all assistants" testId="org-daemon-stop"
        onKeep={() => setConfirmStop(false)}
        onConfirm={() => { setConfirmStop(false); if (running) action.mutate("stop"); }} />
  </>;
  if (compact) return <div className="org-daemon-footer" data-testid="org-daemon-card">
    <div className="org-daemon-compact-row"><span role="status"><i data-running={running} />{query.isPending ? "Checking Leadwright…" : daemonStatusLabel(current)}</span><button type="button" className="org-daemon-manage" aria-expanded={manage} onClick={()=>setManage(value=>!value)}>Manage</button></div>
    {manage && <div className="org-daemon-manage-body">{controls}</div>}
  </div>;
  return <Sheet title="Leadwright daemon" testId="org-daemon-card">{controls}</Sheet>;
}
