import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ModalScrollBody } from "../../components/common/ModalScrollBody";
import { OrgViewerDialog } from "../../components/org/OrgViewerDialog";
import { fetchSessionDrafts, reviewSessionDraft, type MessageReview, type SessionDraft } from "../../lib/assistantWizardApi";
import { baseName } from "../../lib/sessionInfoFormat";

export function useSessionDrafts(enabled: boolean) {
  return useQuery({ queryKey: ["org-session-drafts"], queryFn: fetchSessionDrafts, enabled, retry: false,
    refetchInterval: 60_000, refetchIntervalInBackground: false, gcTime: 0 });
}

function Draft({ item, refresh }: { item: SessionDraft; refresh: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const action = useMutation({ mutationFn: (review: MessageReview) => reviewSessionDraft(item, review), onSuccess: refresh, retry: false });
  const destination = item.destination;
  const queued = item.delivery === "queued";
  const expired = Date.parse(destination.expiresAt) <= Date.now();
  const timedOut = queued && Date.parse(item.pickupExpiresAt ?? "") <= Date.now();
  const blocked = action.isPending || action.isError;
  return <article className="org-form min-w-0 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="grid gap-1">
      <h3 className="text-base font-semibold">{baseName(destination.project)} · {destination.client === "codex" ? "Codex" : "Claude Code"}</h3>
      <p className="org-muted">Session …{destination.sessionId.slice(-8)} · From {item.assistant} · {expired ? "Access expired" : timedOut ? "Queue expired" : queued ? "Queued" : item.approved ? "Approved" : "Draft"} · Not sent</p>
      <details className="org-meta">
        <summary className="cursor-pointer py-1">Destination details</summary>
        <p>{destination.project}</p><p>Session {destination.sessionId}</p>
      </details>
    </header>
    <div className="grid gap-1 border-t border-stone-200 pt-3">
      <h4 className="font-semibold">{item.provenance === "work-outcome" ? "What the agent reported" : "What you wrote"}</h4>
      <blockquote className="m-0 whitespace-pre-wrap text-stone-700" dir="auto">{item.quote}</blockquote>
    </div>
    {editing ? <label className="org-field">Message
      <textarea className="org-control" dir="auto" rows={5} value={text} maxLength={2000} disabled={action.isPending}
        onChange={(event) => setText(event.target.value)} />
      {item.approved && <span className="org-muted font-normal">Saving changes removes your approval.</span>}
    </label> : <div className="grid gap-1"><h4 className="font-semibold">Proposed message</h4>
      <p className="whitespace-pre-wrap" dir="auto">{item.text}</p></div>}
    {action.isError && <div role="alert" className="org-actions">
      <p>{action.variables?.action === "queue" ? "Could not confirm the queue. Check Message access and the budget on the assistant page before trying again." : "Could not confirm the change. Reload to check the message and its destination."}</p>
      <button type="button" className="btn-outline btn-row-level" onClick={async () => { await refresh(); action.reset(); }}>Reload</button>
    </div>}
    {queued && !timedOut && !expired && <p className="org-muted">Waiting for the next prompt in this session until {new Date(item.pickupExpiresAt!).toLocaleTimeString()}. Check Message history on the assistant page for receipts.</p>}
    {!editing && !queued && item.approved && !expired && <p className="org-muted">Queue for the next prompt in this session. This will not start the session. The receiving client must have Leadwright enabled.</p>}
    {!editing && !queued && !item.approved && !expired && <p className="org-muted">Approval saves this draft for sending. It does not send a message.</p>}
    <div className="org-actions">
      {editing ? <>
        <button type="button" className="btn-outline btn-row-level" disabled={action.isPending} onClick={() => { setText(item.text); setEditing(false); }}>Cancel</button>
        <button type="button" className="btn-primary" disabled={blocked || expired || !text.trim() || text === item.text}
          onClick={() => action.mutate({ action: "edit", text })}>Save draft</button>
      </> : <>
        <button type="button" className="btn-outline btn-row-level" disabled={blocked} onClick={() => action.mutate({ action: "reject" })}>{queued ? "Cancel message" : "Dismiss"}</button>
        {!queued && !expired && <button type="button" className="btn-outline btn-row-level" disabled={blocked} onClick={() => setEditing(true)}>Edit</button>}
        {!queued && !expired && item.approved && <button type="button" className="btn-primary" disabled={blocked}
          onClick={() => action.mutate({ action: "queue" })}>Queue message</button>}
        {!queued && !expired && !item.approved && <button type="button" className="btn-primary" disabled={blocked}
          onClick={() => action.mutate({ action: "approve" })}>Approve draft</button>}
      </>}
    </div>
  </article>;
}

export function InboxSessionDrafts({ query }: { query: ReturnType<typeof useSessionDrafts> }) {
  const [open, setOpen] = useState(false);
  const drafts = query.isError ? [] : query.data?.proposals ?? [];
  useEffect(() => { if (drafts.length === 0) setOpen(false); }, [drafts.length]);
  if (query.isError) return <div role="status" className="inbox-banner is-warn">
    <span className="inbox-banner-body">Could not check session messages.</span>
    <button type="button" className="inbox-banner-link" onClick={() => void query.refetch()}>Retry</button>
  </div>;
  if (!drafts.length) return null;
  return <>
    <div className="inbox-banner is-assistant">
      <span className="inbox-banner-body">{drafts.length} unsent session {drafts.length === 1 ? "message" : "messages"}</span>
      <button type="button" className="inbox-banner-link" onClick={() => setOpen(true)}>Review messages</button>
    </div>
    {open && <OrgViewerDialog open onOpenChange={setOpen} title="Session messages" subtitle="Review the destination and message."
      testId="session-drafts" closeTestId="close-session-drafts" size="max-h-[85vh] w-[min(640px,92vw,var(--safe-w))]">
      <ModalScrollBody className="max-h-full gap-4">
        {drafts.map((item) => <div key={item.id + ":" + item.revision} className="org-card">
          <Draft item={item} refresh={query.refetch} />
        </div>)}
      </ModalScrollBody>
    </OrgViewerDialog>}
  </>;
}
