import { useState } from "react";
import { useObservationCatalogue } from "../../../hooks/useObservationCatalogue";
import { Folder, MessagesSquare, Search } from "lucide-react";
import { useProjects } from "../../../hooks/useProjects";
import { previewWatcherSources, type ClaudeObservation, type CodexObservation, type ObservationSources, type SourceChoice, type WatcherReadFolders } from "../../../lib/assistantWizardApi";
import { OBSERVATION_TITLE_HELP, observationSessionLabel } from "../../../lib/observationSessionLabels";
import { HistoryLookupFallback, ObservationHistoryFields, type HistoryLookup } from "../../org/ObservationHistoryFields";
import { observationProjectLabels, sessionDate } from "../../org/ObservationSourceFields";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { SegmentedControl } from "../../common/SegmentedControl";
import { WrappedSelect } from "../../common/WrappedSelect";

export const clients = ["claude", "codex"] as const;
export const clientNames = { claude: "Claude Code", codex: "Codex" };
type Client = typeof clients[number];
type PickMode = "sessions" | "projects";
type Row<C extends Client, T> = { client: C; id: string; project: string; title: string; at: string; session?: T };
type Item = Row<"claude", ClaudeObservation> | Row<"codex", CodexObservation>;
const none = { mode: "none" } as const;
const limit = 32;
const segments = [
  { value: "sessions", label: <><MessagesSquare size={18} aria-hidden="true" /> Sessions</> },
  { value: "projects", label: <><Folder size={18} aria-hidden="true" /> Entire projects</> },
] as const;

function count(choice: ObservationSources[Client]): number {
  return choice.mode === "projects" ? choice.projects.length : choice.mode === "sessions" ? choice.sessions.length : 0;
}

export const selectedSourceCount = (value: ObservationSources) => count(value.claude) + count(value.codex);

function updateChoice<T>(mode: PickMode, current: SourceChoice<T>, project: string, session: T | undefined, matches: (session: T) => boolean): SourceChoice<T> {
  if (mode === "projects") {
    const previous = current.mode === mode ? current.projects : [];
    const projects = previous.includes(project) ? previous.filter((item) => item !== project) : [...previous, project];
    return projects.length ? { mode, projects } : none;
  }
  if (!session) return current;
  const previous = current.mode === mode ? current.sessions : [];
  const sessions = previous.some(matches) ? previous.filter((item) => !matches(item)) : [...previous, session];
  return sessions.length ? { mode, sessions } : none;
}

export function WatcherSources({ folders, value, set, historyReady = false, onHistoryPending }: { folders: WatcherReadFolders; value: ObservationSources; set: (value: ObservationSources) => void; historyReady?: boolean; onHistoryPending?: (pending: boolean) => void }) {
  const [mode, setMode] = useState<PickMode>("sessions");
  const [client, setClient] = useState<Client | "all">("all");
  const [search, setSearch] = useState("");
  const [lookup, setLookup] = useState<string>();
  const [historyLookup, setHistoryLookup] = useState<HistoryLookup>();
  const [replace, setReplace] = useState<Item>();
  const registry = useProjects();
  const catalog = useObservationCatalogue(["watcher-catalog", folders, lookup],
    (page, signal) => previewWatcherSources(folders, lookup, signal, page));
  const current = catalog.current;
  const selected = [
    ...(value.claude.mode === "sessions" ? value.claude.sessions.map((session) => ({ client: "claude" as const, id: session.sessionId, session })) : []),
    ...(value.codex.mode === "sessions" ? value.codex.sessions.map((session) => ({ client: "codex" as const, id: session.threadId, session })) : []),
  ];
  const scopedRows = [
    ...(current?.claude ?? []).map(({ title, at, ...session }) => ({ client: "claude" as const, id: session.sessionId, project: session.project, title: title ?? "", at, session })),
    ...(current?.codex ?? []).map(({ title, at, ...session }) => ({ client: "codex" as const, id: session.threadId, project: session.project, title: title ?? "", at, session })),
  ];
  const projectPaths = new Set([...(current?.projects ?? []), ...scopedRows.map(({ project }) => project), ...selected.map(({ session }) => session.project)]);
  const labels = observationProjectLabels([...projectPaths], Array.isArray(registry.data) ? registry.data : []);
  const matches = scopedRows.filter((row) => row.id === lookup && (client === "all" || client === row.client));
  const olderLookup = lookup && mode === "sessions" && historyReady && current && !catalog.isFetching &&
    !matches.some((row) => row.title) ? { session: lookup, client: client === "all" ? (matches.length === 1 ? matches[0]?.client : undefined) : client } : undefined;
  const rows: Item[] = mode === "projects" ? (current?.projects ?? []).flatMap((project) =>
    clients.map((source) => ({ client: source, id: project, project, title: labels.get(project)?.name ?? project, at: "" }))) : [
    ...scopedRows.map((row) => {
      const alias = selected.find((pick) => pick.client === row.client && pick.id === row.id && pick.session.project === row.project)?.session.history?.alias;
      return { ...row, title: alias || row.title };
    }),
    ...selected.filter((pick) => !scopedRows.some((row) => row.client === pick.client && row.id === pick.id))
      .map((pick) => ({ ...pick, project: pick.session.project, title: pick.session.history?.alias ?? "", at: "" })),
  ].sort((a, b) => (sessionDate(b.at)?.dateTime ?? "").localeCompare(sessionDate(a.at)?.dateTime ?? ""));
  const duplicates = new Map<string, number>();
  const rowKey = (row: Item) => JSON.stringify([row.client, row.project, sessionDate(row.at)?.label, row.title]);
  for (const row of rows) duplicates.set(rowKey(row), (duplicates.get(rowKey(row)) ?? 0) + 1);
  const filter = search.trim().toLocaleLowerCase();
  const visible = rows.filter((row) => (client === "all" || row.client === client) &&
    [row.title, row.id, row.project, labels.get(row.project)?.name, clientNames[row.client]].some((part) => part?.toLocaleLowerCase().includes(filter)));

  const replacement = replace && visible.find((row) =>
    row.id === replace.id && row.client === replace.client && row.project === replace.project);

  const choose = (row: Item) => {
    setReplace(undefined);
    const history = historyReady ? { start: { kind: "now" as const } } : undefined;
    const next = row.client === "claude"
      ? { ...value, claude: updateChoice(mode, value.claude, row.project, row.session && { ...row.session, ...(history ? { history } : {}) }, (item) => item.sessionId === row.id) }
      : { ...value, codex: updateChoice(mode, value.codex, row.project, row.session && { ...row.session, ...(history ? { history } : {}) }, (item) => item.threadId === row.id) };
    if (next[row.client].mode === "none" && next.modes) {
      next.modes = { ...next.modes };
      delete next.modes[row.client];
      if (!Object.keys(next.modes).length) delete next.modes;
    }
    set(next);
  };

  return <>
    <SegmentedControl options={segments} value={mode} onChange={(next) => { setMode(next); setSearch(""); setLookup(undefined); setReplace(undefined); setHistoryLookup(undefined); }} label="Source type" />
    {mode === "projects" && <p className="org-muted">Entire projects include future sessions for the selected client.</p>}
    <div className="watcher-search">
      <label className="watcher-search-field"><Search size={18} aria-hidden="true" /><input type="search" aria-label={mode === "sessions" ? "Search sessions" : "Search projects"}
        placeholder={mode === "sessions" ? "Search sessions" : "Search projects"} value={search} onChange={(event) => { setSearch(event.target.value); setLookup(undefined); setReplace(undefined); }} /></label>
      <WrappedSelect className="org-control" aria-label="Filter by client" value={client} onChange={(event) => { setClient(event.target.value as Client | "all"); setReplace(undefined); }}>
        <option value="all">All clients</option><option value="codex">Codex</option><option value="claude">Claude Code</option>
      </WrappedSelect>
    </div>
    {mode === "sessions" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(search.trim()) && lookup !== search.trim() &&
      <button type="button" className="btn-outline" onClick={() => { setLookup(search.trim()); setReplace(undefined); }}>Find session by ID</button>}
    {olderLookup && <HistoryLookupFallback lookup={olderLookup} found={matches.length > 0} open={setHistoryLookup} />}
    {catalog.isFetching && <p role="status">{lookup ? "Checking this session ID…" : "Checking available sources…"}</p>}
    <div className="org-actions">
      <button type="button" className="btn-outline btn-row-level" disabled={catalog.isFetching}
        onClick={() => { setReplace(undefined); void catalog.refresh(); }}>Refresh sessions</button>
      {(catalog.isError || current?.incomplete) && <p role="status">{catalog.isError ? "Sources could not be loaded." : "The source list is incomplete."}</p>}
    </div>
    {mode === "sessions" && catalog.changed && <p role="status">The list changed. Refresh sessions to continue.</p>}
    {mode === "sessions" && <p className="org-muted">Select up to 32 sessions per client. {historyReady && "New selections start from now unless you choose an earlier start. "}{OBSERVATION_TITLE_HELP}</p>}
    <ConfirmDialog leadwright open={Boolean(replacement)} title="Confirm source change" testId="watcher-confirm-source"
      text={replacement && (mode === "projects"
        ? `This selects current and future ${clientNames[replacement.client]} sessions in ${replacement.title}.` +
          (value[replacement.client].mode === "sessions" ? " It replaces your individual selections for that client." : "")
        : `This replaces your whole-project selection for ${clientNames[replacement.client]} with an individual session.`)}
      tone="primary" keepLabel="Cancel" confirmLabel={mode === "projects" ? "Allow entire project" : "Replace selection"}
      onKeep={() => setReplace(undefined)} onConfirm={() => { if (replacement) choose(replacement); }} />
    <div className="watcher-list">
      <div className="watcher-list-label"><strong>{mode === "sessions" ? "Recent sessions" : "Current and future sessions"}</strong>
        {mode === "sessions" && <span>Newest first</span>}</div>
      {!catalog.isPending && !catalog.isError && !visible.length && <p className="watcher-list-label">No matching {mode}. Check the allowed folders or change your filter.</p>}
      {visible.map((row) => {
        const choice = value[row.client];
        const checked = choice.mode === "projects" ? mode === "projects" && choice.projects.includes(row.project) :
          mode === "sessions" && (row.client === "claude"
            ? value.claude.mode === "sessions" && value.claude.sessions.some((item) => item.sessionId === row.id)
            : value.codex.mode === "sessions" && value.codex.sessions.some((item) => item.threadId === row.id));
        const time = sessionDate(row.at);
        const project = labels.get(row.project);
        const display = observationSessionLabel(project?.name ?? row.project, clientNames[row.client], row.id, row.title);
        return <label className="watcher-list-row" key={row.client + ":" + row.id} title={mode === "sessions" ? row.id : row.project}>
          <input type="checkbox" checked={checked} disabled={catalog.isFetching || (!checked && choice.mode === mode && count(choice) >= limit)}
            onChange={() => (!checked && mode === "projects") || (choice.mode !== "none" && choice.mode !== mode) ? setReplace(row) : choose(row)} />
          <span><strong>{display.heading}</strong>
            <small>{display.unavailable ? <span>{display.unavailable}</span> : <>{mode === "sessions" && `${project?.name ?? row.project} · `}{clientNames[row.client]}</>}
              {time && <> · <time dateTime={time.dateTime}>{time.label}</time></>}
              {project?.detail && ` · ${project.detail}`}
              {mode === "sessions" && row.title && (duplicates.get(rowKey(row)) ?? 0) > 1 && ` · ${row.id.slice(-8)}`}</small>
          </span>
        </label>;
      })}
    </div>
    {mode === "sessions" && catalog.hasNextPage && <button type="button" className="btn-outline self-start" disabled={catalog.isFetching}
      onClick={() => void catalog.fetchNextPage()}>Load older sessions</button>}
    {historyReady && mode === "sessions" && <ObservationHistoryFields value={value} set={set} scope={folders} seed={historyLookup} onPending={onHistoryPending}
      projects={new Map((current?.projects ?? []).map((project) => [project, labels.get(project)?.name ?? project]))} />}
    {selectedSourceCount(value) > 0 && <details className="org-fieldset">
      <summary>Review selection ({selectedSourceCount(value)})</summary>
      <ul className="watcher-selected">
        {clients.flatMap((source) => {
          const choice = value[source];
          const picks = choice.mode === "projects" ? choice.projects.map((project) => ({ id: project, project, entire: true, alias: undefined })) :
            choice.mode === "sessions" ? choice.sessions.map((session) => ({
              id: "sessionId" in session ? session.sessionId : session.threadId, project: session.project, entire: false, alias: session.history?.alias,
            })) : [];
          return picks.map(({ id, project, entire, alias }) => {
            const name = labels.get(project)?.name ?? project;
            if (entire) return <li key={source + ":" + id}>{name} · {clientNames[source]} · Entire project</li>;
            const scoped = scopedRows.find((row) => row.client === source && row.id === id && row.project === project);
            const display = observationSessionLabel(name, clientNames[source], id, alias || scoped?.title);
            const date = sessionDate(scoped?.at);
            return <li key={source + ":" + id}>{display.heading}
              {display.unavailable ? ` · ${display.unavailable}` : ` · ${name} · ${clientNames[source]}`}
              {date && <> · <time dateTime={date.dateTime}>{date.label}</time></>}</li>;
          });
        })}
      </ul>
      <button type="button" className="btn-outline self-start"
        onClick={() => { setReplace(undefined); set({ claude: none, codex: none }); }}>Clear selection</button>
    </details>}
  </>;
}
