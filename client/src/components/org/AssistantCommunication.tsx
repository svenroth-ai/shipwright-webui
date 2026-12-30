import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fetchCommunication, saveCommunication, type CommunicationAccess } from "../../lib/assistantWizardApi";
import { ProfileRowContent, Sheet } from "./assistant/assistantBits";
import { MessagesSquare } from "lucide-react";

export function AssistantCommunication({ id, stage, embedded = false }: { id: string; stage: string; embedded?: boolean }) {
  const [editing, setEditing] = useState(false);
  const access = useQuery({ queryKey: ["assistant-communication", id], queryFn: () => fetchCommunication(id),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false });
  const data = access.data;
  const names = data?.people.filter((p) => data.recipients.includes(p.id)).map((p) => p.name) ?? [];
  const hint = stage === "acts" ? "This assistant can send messages and reply without asking you first."
    : stage === "proposes" ? "You review each message or reply before it goes out."
    : "While watching, this assistant cannot send messages or reply. You can choose contacts for later.";
  const content = <div className={editing ? "org-form lw-form-surface lw-task-form rounded-lg p-3" : "org-form"}>
      {access.isPending ? <p role="status">Checking permissions…</p> : data === null ?
        <p className="org-muted">Update Leadwright to manage who this assistant can contact.</p> : access.isError || !data ?
        <div role="alert">Could not check communication permissions. <button type="button" className="btn-outline btn-row-level"
          onClick={() => void access.refetch()}>Retry</button></div> : editing ?
        <Editor key={id + ":" + data.rev} id={id} initial={data} hint={hint} watching={stage === "watches"}
          close={() => setEditing(false)} refresh={async () => { await access.refetch(); setEditing(false); }} /> :
        <button type="button" className="assistant-summary-row" aria-label="Manage communication" onClick={() => setEditing(true)}>
          <ProfileRowContent icon={MessagesSquare} title="Manage communication" description={!data.enabled ? "Messages are off" : names.length ? (stage === "watches" ? "Selected for later: " : "Can contact: ") + names.join(", ") : stage === "watches" ? "Watching only" : "Replies only"} />
        </button>}
    </div>;
  return embedded ? <div data-testid="assistant-communication">{content}</div> : <Sheet title="Communication" testId="assistant-communication">{content}</Sheet>;
}

function Editor({ id, initial, hint, watching, close, refresh }: {
  id: string; initial: CommunicationAccess; hint: string; watching: boolean; close: () => void; refresh: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [selected, setSelected] = useState(initial.recipients);
  const save = useMutation({ mutationFn: () => saveCommunication(id, { rev: initial.rev, enabled, recipients: selected }),
    retry: false, onSuccess: refresh });
  const changed = enabled !== initial.enabled || selected.length !== initial.recipients.length ||
    selected.some((value) => !initial.recipients.includes(value));
  const busy = save.isPending || save.isError;
  return <>
    <label className="org-choice sw-switch-row">
      <input type="checkbox" className="sw-switch" checked={enabled} disabled={busy} onChange={(e) => setEnabled(e.target.checked)} />
      <span className="font-medium">Allow messages</span>
    </label>
    {enabled ? <>
      <p className="org-muted">{hint}</p>
      <fieldset className="grid min-w-0 gap-1 pt-2" disabled={busy}>
        <legend className="font-medium">Who can this assistant contact first?</legend>
        {initial.people.map(({ id: person, name }) => <label key={person} className="org-choice min-h-11">
          <input type="checkbox" className="size-4 shrink-0 accent-[var(--color-text)]" checked={selected.includes(person)} disabled={!selected.includes(person) && selected.length >= 32}
            onChange={(e) => setSelected(e.target.checked ? [...selected, person] : selected.filter((v) => v !== person))} />
          <span>{name}</span>
        </label>)}
        {selected.length >= 32 && <p role="status">You can select up to 32 assistants.</p>}
        {!initial.people.length && <p className="org-muted">No other assistants available.</p>}
      </fieldset>
      {!watching && !selected.length && <p className="org-muted">With no one selected, this assistant can only reply to messages it receives.</p>}
    </> : <p className="org-muted">When off, this assistant cannot send or receive messages. Your selection is saved.</p>}
    {save.isError ? <div role="alert">Could not confirm the change. Check the latest permissions before trying again.
      <button type="button" className="btn-outline btn-row-level" onClick={() => void refresh()}>Reload</button></div> :
      <div className="org-actions">
        <button type="button" className="btn-outline btn-row-level" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="btn-primary" disabled={busy || !changed} onClick={() => save.mutate()}>{busy ? "Saving…" : "Save"}</button>
      </div>}
  </>;
}
