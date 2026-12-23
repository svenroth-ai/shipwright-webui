import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantKeys } from "../../../lib/assistantApi";
import { skillBackup } from "../../../lib/skillMdApi";
import { ConfirmDialog } from "../../common/ConfirmDialog";

export function SkillBackupPanel({ assistantId, skill, editing = false }: {
  assistantId: string;
  skill: string;
  editing?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [restoreToken, setRestoreToken] = useState<string | null>(null);
  const client = useQueryClient();
  const key = ["skill-backup", assistantId, skill];
  const chart = useOrgChart();
  const status = useQuery({
    queryKey: key, queryFn: () => skillBackup(assistantId, { action: "status" }), enabled: editing || expanded, retry: false, refetchOnWindowFocus: false,
  });
  const restore = useMutation({
    mutationFn: (token: string) => skillBackup(assistantId, { action: "restore", token }),
    onSuccess: async (view) => {
      client.setQueryData(key, view);
      client.removeQueries({ queryKey: assistantKeys.skill(assistantId) });
      await client.invalidateQueries({ queryKey: assistantKeys.overview(assistantId) });
    },
    onError: () => { void client.invalidateQueries({ queryKey: key }); },
  });
  const view = status.data?.skill === skill ? status.data : null;
  const affected = view?.affected.map((id) => chart.data?.leads[id]?.name ?? id).join(", ");

  const content = (
    <div className="flex flex-col gap-2 text-sm">
      {status.isPending && <p role="status">Checking the backup folder…</p>}
      {status.isError && <>
        <p role="alert">{status.error.message}</p>
        <button type="button" className="btn-outline self-start" onClick={() => void status.refetch()}>Check backup again</button>
      </>}
      {view && !status.isError && (
        <>
          <p>Leadwright saves the previous instructions in this private folder before saving changes.</p>
          <p className="[overflow-wrap:anywhere]"><code>{view.backupDirectory}</code></p>
          {editing ? <p>To restore a backup, close the editor and open Skill backup here.</p> :
            view.token ? <button type="button" className="btn-outline self-start" disabled={restore.isPending}
              onClick={() => setRestoreToken(view.token)}>Restore previous instructions</button> :
              !restore.isSuccess && <p>There is no backup that matches the current instructions.</p>}
        </>
      )}
      {restore.isPending && <p role="status">Restoring the previous instructions…</p>}
      {restore.isError && <p role="alert">{restore.error.message}</p>}
      {restore.isSuccess && <p role="status">Previous instructions restored.</p>}
    </div>
  );

  if (editing) return <section aria-label="Skill backup" className="flex flex-col gap-2">{content}</section>;
  return <>
    <details className="w-full" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="btn-outline btn-row-level w-fit cursor-pointer">Skill backup</summary>
      {expanded && content}
    </details>
    <ConfirmDialog leadwright open={restoreToken !== null} title="Restore previous instructions?"
      text={<>This replaces the current instructions for every assistant using this skill.
        {affected && <> It affects <strong>{affected}</strong>.</>} It can also affect users outside this organisation.</>}
      keepLabel="Cancel" confirmLabel="Restore instructions" tone="primary" testId="skill-backup-restore"
      onKeep={() => setRestoreToken(null)} onConfirm={() => {
        if (restoreToken !== null) restore.mutate(restoreToken);
        setRestoreToken(null);
      }} />
  </>;
}
