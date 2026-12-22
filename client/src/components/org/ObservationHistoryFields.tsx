import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { findHistoricalSource, type ObservationHistory, type ObservationHistoryStart, type ObservationSources,
  type WatcherReadFolders } from "../../lib/assistantWizardApi";
import { observationStartInstants } from "../../lib/observationStartTime";
import { WrappedSelect } from "../common/WrappedSelect";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const now = { kind: "now" } as const;
const clientNames = { claude: "Claude Code", codex: "Codex" } as const;

function localDateAndTime(at: string, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join("-") + "T" + [parts.hour, parts.minute].join(":");
}

function StartChoice({ action, apply, label = "Start observing", initial = now, onPending }: {
  action: string; label?: string; onPending: (id: string, pending: boolean) => void; apply: (value: ObservationHistoryStart) => void; initial?: ObservationHistoryStart;
}) {
  const id = useId();
  const [kind, setKind] = useState(initial.kind);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const initialLocal = initial.kind === "date" ? localDateAndTime(initial.at, zone) : "";
  const [local, setLocal] = useState(initialLocal);
  const [instant, setInstant] = useState(initial.kind === "date" ? initial.at : "");
  const times = kind === "date" ? observationStartInstants(local, zone) : [];
  const chosen = times.length === 1 ? times[0] : instant;
  const [modified, setModified] = useState(false);
  useEffect(() => { onPending(id, modified); }, [id, modified, onPending]);
  useEffect(() => () => onPending(id, false), [id, onPending]);
  const valid = chosen !== undefined && times.includes(chosen) && Date.parse(chosen) <= Date.now();
  return <div className="grid gap-2">
    <label htmlFor={id} className="org-field">{label}</label>
    <WrappedSelect id={id} className="org-control" value={kind} onChange={(event) => { setKind(event.target.value as ObservationHistoryStart["kind"]); setModified(true); }}>
      <option value="now">From now</option><option value="date">From a date and time</option><option value="all">All available history</option>
    </WrappedSelect>
    {kind === "date" && <>
      <label className="org-field" htmlFor={id + "-local"}>Local date and time ({zone})</label>
      <input id={id + "-local"} type="datetime-local" className="org-control" value={local}
        onChange={(event) => { setLocal(event.target.value); setInstant(""); setModified(true); }} />
      {times.length > 1 && <label className="org-field">This time occurs twice. Choose which one.
        <WrappedSelect className="org-control" value={instant} onChange={(event) => { setInstant(event.target.value); setModified(true); }}>
          <option value="">Choose an occurrence</option>
          {times.map((at, index) => <option key={at} value={at}>{index === 0 ? "First" : "Second"} ({at.slice(11, 16)} UTC)</option>)}
        </WrappedSelect>
      </label>}
      {local && !valid && times.length < 2 && <p role="status" className="org-muted">Choose a valid local time that is already past.</p>}
    </>}
    <button type="button" className="btn-outline self-start" disabled={kind === "date" && !valid}
      onClick={() => { apply(kind === "date" && chosen ? { kind, at: chosen } : kind === "all" ? { kind } : now); setModified(false); }}>{action}</button>
    {modified && <button type="button" className="btn-outline self-start" onClick={() => {
      setKind(initial.kind); setLocal(initialLocal); setInstant(initial.kind === "date" ? initial.at : ""); setModified(false);
    }}>Keep current start</button>}
  </div>;
}

export type HistoryLookup = { session: string; client?: keyof typeof clientNames };

export function HistoryLookupFallback({ lookup, found, open }: { lookup: HistoryLookup; found: boolean; open: (lookup: HistoryLookup) => void }) {
  const { session, client } = lookup;
  useEffect(() => { open({ session, client }); }, [client, open, session]);
  return <div className="org-actions">
    <p className="org-muted">{found ? "The title could not be verified." : "This session was not found in the current list."}</p>
    <button className="btn-outline btn-row-level" type="button" onClick={() => open(lookup)}>Check older sessions</button>
  </div>;
}

export function ObservationHistoryFields({ value, set, projects, scope, seed, onPending }: {
  value: ObservationSources; set: (value: ObservationSources) => void; projects: ReadonlyMap<string, string>;
  scope: WatcherReadFolders | { assistant: string }; seed?: HistoryLookup | undefined; onPending?: ((pending: boolean) => void) | undefined;
}) {
  const id = useId();
  const [client, setClient] = useState<"" | "claude" | "codex">("claude");
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!seed || !details.current) return;
    setClient(seed.client ?? "");
    setSession(seed.session);
    setProject("");
    setLookup(undefined);
    details.current.open = true;
    details.current.querySelector<HTMLSelectElement>(seed.client ? "[data-history-project]" : "[data-history-client]")?.focus();
  }, [seed]);
  const [session, setSession] = useState("");
  const [project, setProject] = useState("");
  const [lookup, setLookup] = useState<{ client: "claude" | "codex"; session: string; project: string }>();
  const [unapplied, setUnapplied] = useState<ReadonlySet<string>>(() => new Set());
  const pending = useCallback((field: string, dirty: boolean) => setUnapplied((prev) => {
    if (prev.has(field) === dirty) return prev;
    const next = new Set(prev);
    if (dirty) next.add(field);
    else next.delete(field);
    return next;
  }), []);
  const hasUnapplied = unapplied.size > 0;
  useEffect(() => { onPending?.(hasUnapplied); }, [hasUnapplied, onPending]);
  useEffect(() => () => onPending?.(false), [onPending]);
  const validLookup = lookup !== undefined && projects.has(lookup.project);
  const result = useQuery({
    queryKey: ["historical-source", scope, lookup],
    queryFn: ({ signal }) => findHistoricalSource({ ...scope, ...lookup! }, signal), enabled: validLookup,
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const claude = value.claude.mode === "sessions" ? value.claude.sessions : [];
  const codex = value.codex.mode === "sessions" ? value.codex.sessions : [];
  const sessions = [
    ...claude.map((row) => ({ ...row, id: row.sessionId, client: "claude" as const })),
    ...codex.map((row) => ({ ...row, id: row.threadId, client: "codex" as const })),
  ];
  const sharedStart = sessions[0]?.history?.start;
  const commonStart = sharedStart !== undefined && sessions.every((row) => JSON.stringify(row.history?.start) === JSON.stringify(sharedStart)) ? sharedStart : undefined;
  const historicalCount = sessions.filter((row) => row.history && row.history.start.kind !== "now").length;
  const change = (source: "claude" | "codex", sessionId: string, modify: (history: ObservationHistory | undefined) => ObservationHistory) => {
    if (source === "claude") set({ ...value, claude: { mode: "sessions", sessions: claude.map((row) =>
      row.sessionId === sessionId ? { ...row, history: modify(row.history) } : row) } });
    else set({ ...value, codex: { mode: "sessions", sessions: codex.map((row) =>
      row.threadId === sessionId ? { ...row, history: modify(row.history) } : row) } });
  };
  const setCommon = (start: ObservationHistoryStart) => set({
    ...value,
    claude: claude.length ? { mode: "sessions", sessions: claude.map((row) => ({ ...row, history: { ...row.history, start } })) } : value.claude,
    codex: codex.length ? { mode: "sessions", sessions: codex.map((row) => ({ ...row, history: { ...row.history, start } })) } : value.codex,
  });
  const canAdd = validLookup && result.isSuccess && result.data.status === "available" && !result.isFetching &&
    value[lookup.client].mode !== "projects" && (lookup.client === "claude" ? claude : codex).length < 32 &&
    !sessions.some((row) => row.id === lookup.session && row.client === lookup.client);
  const add = () => {
    if (!canAdd || lookup === undefined) return;
    const history = { start: now };
    if (lookup.client === "claude") set({ ...value, claude: { mode: "sessions",
      sessions: [...claude, { sessionId: lookup.session, project: lookup.project, history }] } });
    else set({ ...value, codex: { mode: "sessions",
      sessions: [...codex, { threadId: lookup.session, project: lookup.project, history }] } });
    setLookup(undefined);
  };
  return <details className="org-fieldset" ref={details}>
    <summary>Older sessions and start times{hasUnapplied ? " · Unapplied start" : ""}</summary>
    <div className="grid gap-3 pt-2">
      <p className="org-muted">Choose an individual session and when to begin. Only activity recorded in its allowed project can be used. The host scans earlier activity in batches. Reviews use the usual schedule and budget.</p>
      {sessions.length > 0 && <>
        <p className="org-muted">{historicalCount} of {sessions.length} selected sessions start before confirmation.</p>
        <StartChoice key={JSON.stringify(commonStart)} label="Start for selected sessions" action="Use for selected sessions" apply={setCommon}
          onPending={pending} {...(commonStart === undefined ? {} : { initial: commonStart })} />
        <details>
          <summary>Individual start times and labels</summary>
          <ul className="grid gap-3">
            {sessions.map((row) => <li className="org-fieldset grid gap-2" key={row.client + row.id}>
              <strong>{row.history?.alias || projects.get(row.project) || row.project} · {clientNames[row.client]} · {row.id.slice(-8)}</strong>
              <p className="org-muted">{row.history?.start.kind === "date" ? new Date(row.history.start.at).toLocaleString() :
                row.history?.start.kind === "all" ? "All available history" : row.history ? "From now" : "Uses the current observation window"}</p>
              <details className="grid gap-2">
                <summary>Edit start and label</summary>
                <div className="grid gap-2 pt-2">
                  <StartChoice key={JSON.stringify(row.history?.start)} action="Use for this session" onPending={pending} apply={(start) => change(row.client, row.id, (history) => ({ ...history, start }))} initial={row.history?.start} />
                  {row.history && <label className="org-field">Session label (optional)
                    <input className="org-control" maxLength={90} value={row.history?.alias ?? ""}
                      onChange={(event) => {
                        const alias = event.target.value;
                        change(row.client, row.id, () => ({ start: row.history!.start, alias: alias || undefined }));
                      }}
                      onBlur={(event) => {
                        const alias = event.target.value.trim();
                        if (alias !== event.target.value) change(row.client, row.id, () => ({ start: row.history!.start, alias: alias || undefined }));
                      }} />
                  </label>}
                </div>
              </details>
            </li>)}
          </ul>
        </details>
      </>}
      <div className="grid gap-2">
        {seed && <p className="org-muted">Choose an allowed project to check this session. {client === "" && "Choose the client first."}</p>}
        <label htmlFor={id + "-client"} className="org-field">Client for exact lookup</label>
        <WrappedSelect id={id + "-client"} data-history-client className="org-control" value={client} onChange={(event) => { setClient(event.target.value as typeof client); setLookup(undefined); }}>
          <option value="" disabled>Choose a client</option><option value="claude">Claude Code</option><option value="codex">Codex</option>
        </WrappedSelect>
        <label htmlFor={id + "-project"} className="org-field">Allowed project</label>
        <WrappedSelect id={id + "-project"} data-history-project className="org-control" value={project} onChange={(event) => { setProject(event.target.value); setLookup(undefined); }}>
          <option value="">Choose a project</option>
          {[...projects].map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </WrappedSelect>
        <label htmlFor={id + "-session"} className="org-field">Full session ID</label>
        <input id={id + "-session"} className="org-control" value={session} onChange={(event) => { setSession(event.target.value); setLookup(undefined); }} />
        <button type="button" className="btn-outline self-start" disabled={!client || !uuid.test(session.trim()) || !projects.has(project) || result.isFetching}
          onClick={() => {
            if (!client) return;
            const selected = { client, project, session: session.trim() };
            if (lookup?.session === selected.session && lookup.client === client && lookup.project === project) void result.refetch();
            else setLookup(selected);
          }}>Check this project</button>
        {validLookup && result.isFetching && <p role="status">Checking the session’s permitted activity…</p>}
        {validLookup && !result.isFetching && (result.isError || result.data?.status === "unavailable" || result.data?.status === "incomplete") &&
          <p role="status">The session could not be confirmed in this project. It may be outside the allowed folders or the scan may be incomplete.</p>}
        {validLookup && result.data?.status === "unsupported" && <p role="status">Update Leadwright to look up older sessions.</p>}
        {validLookup && result.data?.status === "available" && <>
          <p>Title unavailable · {lookup.session.slice(-8)} · {projects.get(lookup.project)} · {new Date(result.data.lastAt).toLocaleDateString()}</p>
          {result.data.incomplete && <p className="org-muted">Only part of the available history was confirmed.</p>}
          <button type="button" className="btn-outline self-start" disabled={!canAdd} onClick={add}>Add this session</button>
          {!canAdd && <p className="org-muted">Select individual sessions for this client and keep the total within 32. A selected session can only be added once.</p>}
        </>}
      </div>
    </div>
  </details>;
}
