import { WrappedSelect } from "../common/WrappedSelect";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useProjects } from "../../hooks/useProjects";
import { messageAccess, type MessageAccessChange, fetchMessageHistory, fetchDestinations, fetchObservationCatalog, saveDestinations, type DestinationAccess, type MessageTarget } from "../../lib/assistantWizardApi";
import { observationProjectLabels, ProjectName, sessionDate } from "./ObservationSourceFields";
import { MessagePickupHelp } from "./MessagePickupHelp";
import { Sheet } from "./assistant/assistantBits";

type Target = Omit<MessageTarget, "expiresAt">;
const key = (item: Target) => item.client + ":" + item.sessionId;

export function AssistantDestinations({ id, stage }: { id: string; stage: string }) {
  const [open, setOpen] = useState(false);
  const access = useQuery({ queryKey: ["org-destinations", id], queryFn: () => fetchDestinations(id), enabled: open, retry: false, gcTime: 0, staleTime: 0 });
  return <Sheet title="Message access" testId="assistant-message-access">
    <div className="org-form">
      <p className="org-muted">{stage === "watches" ? "While watching, this assistant cannot send messages." :
        "Choose which sessions this assistant may contact. Observation alone never allows messages."}</p>
      {!open && <div className="org-actions"><button className="btn-outline btn-row-level" type="button" onClick={() => setOpen(true)}>Manage destinations</button></div>}
      {open && (access.isFetching ? <p role="status">Checking access…</p> :
        access.isError || !access.data ? <p role="alert">Could not read destinations. Check that Leadwright is up to date.</p> :
        access.data.editable ? <DestinationForm key={access.data.rev} id={id} current={access.data} refresh={() => void access.refetch()} /> :
        <p>Restore this assistant to edit access.</p>)}
      {open && <div className="org-actions"><button type="button" className="btn-outline btn-row-level" onClick={() => setOpen(false)}>Close</button></div>}
    </div>
  </Sheet>;
}

function MessageHistory({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const history = useQuery({ queryKey: ["org-message-history", id], queryFn: () => fetchMessageHistory(id), enabled: open, retry: false, gcTime: 0, staleTime: 0 });
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer py-2 font-medium">Message history</summary>
    {open && (history.isFetching ? <p role="status">Checking receipts…</p> : history.isError || history.data?.supported === false
      ? <p role="alert">Could not check receipts.</p>
      : !history.data?.proposals.length ? <p>No past messages.</p>
      : history.data.proposals.map((item) => <div className="grid gap-2 border-t border-[var(--color-border)] py-3 [overflow-wrap:anywhere]" key={item.id}>
        <strong>{item.rejected ? "Dismissed" : item.delivery === "acknowledged" ? "Receipt confirmed" : "Handed off · Receipt unconfirmed"}</strong>
        <p className="org-meta">{item.destination.client === "codex" ? "Codex" : "Claude Code"} · {item.destination.project} · …{item.destination.sessionId.slice(-8)}</p>
        <p className="whitespace-pre-wrap" dir="auto">{item.text}</p>
        {!item.rejected && item.delivery === "handed-off" && <p className="org-muted">Leadwright will not send this again.</p>}
      </div>))}
  </details>;
}

function Connection({ id, current, target, refresh }: { id: string; current: DestinationAccess; target: string; refresh: () => void }) {
  const [limit, setLimit] = useState(1);
  const [open, setOpen] = useState(false);
  const status = useQuery({ queryKey: ["org-message-connection", id, current.rev, target], retry: false, enabled: open, gcTime: 0, staleTime: 0,
    queryFn: () => messageAccess(id, current.rev, target, { kind: "connection", action: "status" }) });
  const change = useMutation({ mutationFn: (request: MessageAccessChange) => messageAccess(id, current.rev, target, request),
    onSuccess: async (_, request) => { if (request.kind === "automation") refresh(); else await status.refetch(); } });
  const automatic = current.automatic?.[target];
  const busy = change.isPending || status.isFetching;
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer py-2 font-medium">Delivery settings{automatic ? " · Automatic" : ""}</summary>
    {open && <div className="grid min-w-0 gap-3">
      {status.isPending && <p role="status">Checking settings…</p>}
      {change.isError || status.isError ? <div role="alert">Could not confirm the settings.
        <button type="button" className="btn-outline btn-row-level" onClick={refresh}>Reload</button>
      </div> : status.data && <>
        <p>{status.data.enabled ? (current.capped ? "Pickup is configured but paused." : "Pickup is on. Queued messages wait for the next prompt in this session.") : "Pickup is off. This session cannot receive messages."}</p>
        <MessagePickupHelp client={target.startsWith("codex:") ? "codex" : "claude"} />
        <div className="org-actions">
          <button type="button" className="btn-outline btn-row-level" disabled={busy || (current.capped && !status.data.enabled)}
            onClick={() => change.mutate({ kind: "connection", action: status.data.enabled ? "disable" : "enable" })}>
            {status.data.enabled ? "Disable pickup" : "Enable pickup"}
          </button>
        </div>
        {automatic ? <>
          <p>Up to {automatic} per day without your review.</p>
          <button type="button" className="btn-outline btn-row-level" disabled={busy}
            onClick={() => change.mutate({ kind: "automation", action: "disable" })}>Require my review</button>
        </> : status.data.enabled && current.canAutomate && <>
          <label className="org-field">Daily limit without review
            <WrappedSelect fill className="sw-select org-control" value={limit} selectedLabel={String(limit)}
              onChange={(event) => setLimit(Number(event.target.value))}>
              {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </WrappedSelect>
          </label>
          <p>Only messages based on your own input can skip review. The receiving session may use more tokens.</p>
          <button type="button" className="btn-outline btn-row-level" disabled={busy}
            onClick={() => change.mutate({ kind: "automation", action: "enable", maxPerDay: limit })}>Allow without review</button>
        </>}
      </>}
    </div>}
  </details>;
}

function DestinationForm({ id, current, refresh }: { id: string; current: DestinationAccess; refresh: () => void }) {
  const [search, setSearch] = useState("");
  const [lookup, setLookup] = useState<string>();
  const [hours, setHours] = useState(24);
  const [choice, choose] = useState("");
  const duration = new Map([[1, "1 hour"], [24, "1 day"], [168, "7 days"]]);
  const registry = useProjects();
  const catalog = useQuery({ queryKey: ["org-observation-catalog", id, lookup], queryFn: () => fetchObservationCatalog(lookup, id), retry: false });
  const save = useMutation({ mutationFn: (targets: MessageTarget[]) => saveDestinations(id, current.rev, targets), onSuccess: refresh });
  const data = catalog.isError ? undefined : catalog.data;
  const options = [
    ...(data?.claude ?? []).map(({ project, sessionId, at }) => ({ client: "claude" as const, sessionId, project, at })),
    ...(data?.codex ?? []).filter((s) => !s.rollout.startsWith("archived_sessions/"))
      .map(({ project, threadId, at }) => ({ client: "codex" as const, sessionId: threadId, project, at })),
  ];
  const active = new Set(current.targets.map(key));
  const paths = [...new Set([...current.targets, ...options].map((item) => item.project))];
  const labels = observationProjectLabels(paths, Array.isArray(registry.data) ? registry.data : []);
  const disabled = save.isPending || save.isError;
  const available = options.filter((item) => !active.has(key(item)) && (!lookup || lookup === item.sessionId));
  const identity = (item: typeof options[number]) => JSON.stringify([key(item), item.project, item.at]);
  const selected = available.find((item) => identity(item) === choice);
  function optionLabel(item: typeof options[number]) {
    const name = labels.get(item.project)?.name ?? item.project;
    const client = item.client === "claude" ? "Claude Code" : "Codex";
    return [name, client, sessionDate(item.at)?.label, item.sessionId.slice(-8)].filter(Boolean).join(" · ");
  }
  function grant() {
    if (!selected || disabled) return;
    const { client, project, sessionId } = selected;
    save.mutate([...current.targets, { client, project, sessionId, expiresAt: new Date(Date.now() + hours * 3600000).toISOString() }]);
  }
  function title(target: Target, at?: string) {
    return <div className="min-w-0 [overflow-wrap:anywhere]">
      <ProjectName project={target.project} labels={labels} />
      <span className="org-meta">{target.client === "claude" ? "Claude Code" : "Codex"} · {sessionDate(at)?.label ?? "Session"} · {target.sessionId.slice(-8)}</span>
      <details className="org-meta"><summary>Session ID</summary>{target.sessionId}</details>
    </div>;
  }
  return <>
    {current.capped && <p className="org-muted">Delivery is paused. Leadwright cannot check the cost of the receiving session against this assistant’s budget.</p>}
    <MessageHistory id={id} />
    <h3 className="font-medium">Allowed sessions</h3>
    {!current.targets.length && <p>No sessions allowed.</p>}
    {current.targets.map((target) => <div className="org-fieldset" key={key(target)}>
      {title(target, options.find((item) => key(item) === key(target))?.at)}
      <p>{Date.parse(target.expiresAt) <= Date.now() ? "Expired" : "Allowed until"} {new Date(target.expiresAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</p>
      {Date.parse(target.expiresAt) > Date.now() && <Connection id={id} current={current} target={key(target)} refresh={refresh} />}
      <button type="button" className="btn-outline btn-row-level" disabled={disabled}
        onClick={() => save.mutate(current.targets.filter((item) => key(item) !== key(target)))}>Remove access</button>
    </div>)}
    {save.isError && <div role="alert">The change could not be confirmed. <button type="button" className="btn-outline btn-row-level" onClick={refresh}>Reload access</button></div>}
    {current.targets.length < 8 && <>
      <div className="grid min-w-0 gap-3 border-t border-[var(--color-border)] pt-4">
        <h3 className="font-semibold">Add a destination</h3>
        {catalog.isPending ? <p role="status">Checking sessions…</p> : catalog.isError || data?.incomplete
          ? <p role="status">Some sessions could not be listed.</p> : null}
        {available.length ? <label className="org-field">Session
          <WrappedSelect fill className="sw-select org-control" aria-label="Destination session" value={selected ? choice : ""}
            selectedLabel={selected ? optionLabel(selected) : "Choose a session"} onChange={(event) => choose(event.target.value)}>
            <option value="">Choose a session</option>
            {available.map((item) => <option key={identity(item)} value={identity(item)}>{optionLabel(item)}</option>)}
          </WrappedSelect>
        </label> : !catalog.isPending && <p>No matching sessions available.</p>}
        {!selected && <details onToggle={(event) => {
          if (!event.currentTarget.open && (lookup || search)) { setLookup(undefined); setSearch(""); choose(""); }
        }}>
          <summary className="cursor-pointer py-2 font-medium">Find by session ID</summary>
          <label className="org-field">Full session ID<input className="org-control" type="search" value={search}
            onChange={(event) => { setSearch(event.target.value); setLookup(undefined); choose(""); }} /></label>
          <div className="org-actions mt-2">
            <button type="button" className="btn-outline btn-row-level" disabled={!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(search.trim())}
              onClick={() => { setLookup(search.trim()); choose(""); }}>Find destination</button>
          </div>
        </details>}
        {selected && <>
          <details className="org-meta [overflow-wrap:anywhere]"><summary className="cursor-pointer">Verify project and session ID</summary>
            <p>{selected.project}</p><p>{selected.sessionId}</p>
          </details>
          <label className="org-field">Allow access for
            <WrappedSelect fill className="sw-select org-control" aria-label="Access duration" value={hours}
              selectedLabel={duration.get(hours)} onChange={(event) => setHours(Number(event.target.value))}>
              {[...duration].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </WrappedSelect>
          </label>
          <p className="org-muted">This only grants access. No message will be sent.</p>
          <div className="org-actions">
            <button type="button" className="btn-primary" disabled={disabled || catalog.isFetching} onClick={grant}>Allow session</button>
          </div>
        </>}
      </div>
    </>}
  </>;
}
