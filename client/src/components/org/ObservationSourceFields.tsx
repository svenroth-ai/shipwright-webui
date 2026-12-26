import { useId, useState } from "react";
import { AssistantFormGroup } from "./assistant/AssistantFormGroup";
import { HistoryLookupFallback, ObservationHistoryFields, type HistoryLookup } from "./ObservationHistoryFields";
import { useObservationCatalogue } from "../../hooks/useObservationCatalogue";
import { fetchObservationCatalog, previewWatcherSources, type WatcherReadFolders, type ObservationHistory, type ObservationMode, type ObservationSources, type SourceChoice } from "../../lib/assistantWizardApi";
import { WrappedSelect } from "../common/WrappedSelect";
import { useProjects } from "../../hooks/useProjects";
import { OBSERVATION_TITLE_HELP, observationSessionLabel } from "../../lib/observationSessionLabels";
import { baseName } from "../../lib/sessionInfoFormat";
import type { Project } from "../../types";

export const NO_OBSERVATION: ObservationSources = { claude: { mode: "none" }, codex: { mode: "none" } };
export function completeObservationChoice(sources: ObservationSources): boolean {
  return (["claude", "codex"] as const).every((client) => {
    const source = sources[client];
    const mode = sources.modes?.[client];
    return source.mode === "none" || ((!mode || mode.learnFromMe || mode.followWork) &&
      (source.mode === "projects" ? source.projects.length > 0 : source.sessions.length > 0));
  });
}

type Session = { project: string; title?: string; history?: ObservationHistory };
type ProjectLabel = { name: string; detail?: string };
const sessionDay = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const sessionTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const rolloutTime = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3])-([0-5]\d)-([0-5]\d)$/;

export function sessionDate(at: string | undefined): { label: string; dateTime: string } | undefined {
  if (!at) return undefined;
  const rollout = rolloutTime.exec(at);
  if (rollout) {
    // The Codex catalogue returns the filename's wall time, with no timezone.
    const [, day, hour, minute, second] = rollout;
    const calendarDate = new Date(day);
    if (Number.isNaN(calendarDate.valueOf()) || calendarDate.toISOString().slice(0, 10) !== day) return undefined;
    const time = `${hour}:${minute}:${second}`;
    return { label: `${sessionDay.format(calendarDate)}, ${hour}:${minute}`, dateTime: `${day}T${time}` };
  }
  const date = new Date(at);
  if (Number.isNaN(date.valueOf())) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return { label: sessionDay.format(date), dateTime: at };
  if (/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(at)) return { label: `${sessionTime.format(date)} UTC`, dateTime: at };
  return undefined;
}

function projectPathKey(path: string): string {
  return /^[A-Za-z]:[\\/]/.test(path)
    ? path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
    : path.replace(/\/+$/, "") || "/";
}

export function observationProjectLabels(paths: readonly string[], registry: readonly Project[]): Map<string, ProjectLabel> {
  const projects = registry.filter((project) => !project.synthesized && project.name.trim() && project.path);
  const labels = paths.map((projectPath) => {
    const exact = projects.filter((project) => project.path === projectPath);
    const matches = exact.length > 0 ? exact : projects.filter((project) => projectPathKey(project.path) === projectPathKey(projectPath));
    const name = matches.length === 1 ? matches[0].name : undefined;
    return { path: projectPath, name: name ?? (baseName(projectPath) || projectPath), registered: name !== undefined };
  });
  const counts = new Map<string, number>();
  for (const { name } of labels) counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + 1);
  return new Map(labels.map(({ name, path, registered }) => [path, {
    name, detail: !registered || (counts.get(name.toLowerCase()) ?? 0) > 1 ? path : undefined,
  }]));
}

export function ProjectName({ project, labels }: { project: string; labels: ReadonlyMap<string, ProjectLabel> }) {
  const label = labels.get(project);
  return <>
    <span className="block font-medium">{label?.name ?? project}</span>
    {label?.detail && label.detail !== label.name && <span className="org-meta block [overflow-wrap:anywhere]">{label.detail}</span>}
  </>;
}
const modes = {
  none: "None",
  sessions: "Only selected sessions",
  projects: "Entire selected projects, including future sessions",
};

function SourceFields<T extends Session>({ label, value, set, projects, sessions, idOf, labels, focus, onFocusChange, historyReady }: {
  focus: ObservationMode; onFocusChange: (next: ObservationMode) => void; historyReady: boolean;
  label: string; value: SourceChoice<T>; set: (value: SourceChoice<T>) => void;
  projects: readonly string[]; sessions: readonly (T & { at: string })[]; idOf: (item: T) => string;
  labels: ReadonlyMap<string, ProjectLabel>;
}) {
  const id = useId();
  const [showSessionIds, setShowSessionIds] = useState(false);
  const [filter, setFilter] = useState("");
  function mode(next: string) {
    if (next === value.mode) return;
    if (next === "sessions") set({ mode: "sessions", sessions: [] });
    else if (next === "projects") set({ mode: "projects", projects: [] });
    else set({ mode: "none" });
  }
  const allProjects = value.mode === "projects" ? [...new Set([...value.projects, ...projects])] : [];
  const selectedSessions = value.mode === "sessions" ? value.sessions : [];
  const allSessions = new Map<string, T & { at?: string }>(sessions.map((session) => [idOf(session), session]));
  for (const session of selectedSessions) {
    const id = idOf(session);
    const current = allSessions.get(id);
    if (!current) allSessions.set(id, { ...session, title: undefined });
    else if (current.project === session.project && session.history?.alias) allSessions.set(id, { ...current, history: session.history });
  }
  const picked = new Set(selectedSessions.map(idOf));
  const timestampCounts = new Map<string, number>();
  const sessionRows = [...allSessions.entries()].map(([sessionId, session]) => {
    const date = sessionDate(session.at);
    const title = session.history?.alias || session.title;
    const timeKey = JSON.stringify([projectPathKey(session.project), date?.label, title]);
    timestampCounts.set(timeKey, (timestampCounts.get(timeKey) ?? 0) + 1);
    return { sessionId, session, date, timeKey, title };
  });
  const search = filter.trim().toLowerCase();
  const visibleRows = sessionRows.filter(({ sessionId, session, date }) =>
    [session.history?.alias, session.title, sessionId, labels.get(session.project)?.name, session.project, date?.label]
      .some((part) => part?.toLowerCase().includes(search)));
  return (
    <AssistantFormGroup className="org-fieldset" title={label}>
      <label className="org-field" htmlFor={id}>
        Sessions to observe
        <WrappedSelect fill className="sw-select org-control" id={id} value={value.mode} selectedLabel={modes[value.mode]} onChange={(e) => mode(e.target.value)}>
          {Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </WrappedSelect>
      </label>
      {value.mode === "projects" && (
        <div className="org-choices" aria-label={`${label} projects`}>
          {allProjects.length === 0 && <p>No projects are available.</p>}
          {allProjects.map((project) => {
            const item = labels.get(project);
            const name = item?.detail && item.detail !== item.name ? `${item.name} ${item.detail}` : item?.name ?? project;
            return <label key={project} className="org-choice sw-switch-row" title={project}>
              <input type="checkbox" className="sw-switch" checked={value.projects.includes(project)} aria-label={name}
                disabled={!value.projects.includes(project) && value.projects.length >= 32}
                onChange={(e) => set({ mode: "projects", projects: e.target.checked ? [...value.projects, project] : value.projects.filter((p) => p !== project) })} />
              <span><ProjectName project={project} labels={labels} /></span>
            </label>;
          })}
        </div>
      )}
      {value.mode === "sessions" && (
        <>
        {allSessions.size > 0 && <label className="org-field">Search {label} sessions
          <input type="search" className="org-control" value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>}
        <div className="org-choices" aria-label={`${label} sessions`}>
          {allSessions.size === 0 && <p>No sessions are available.</p>}
          {allSessions.size > 0 && visibleRows.length === 0 && <p>No matching sessions.</p>}
          {visibleRows.map(({ sessionId, session, date, timeKey, title }) => {
            const project = labels.get(session.project);
            const display = observationSessionLabel(project?.name ?? session.project, label, sessionId, title);
            return <label key={sessionId} title={session.project} className="org-choice sw-switch-row">
            <input type="checkbox" className="sw-switch" checked={picked.has(sessionId)} disabled={!picked.has(sessionId) && picked.size >= 32}
              onChange={(e) => {
                const { at: _at, title: _title, ...selection } = session;
                const grant = historyReady ? { ...selection, history: { start: { kind: "now" as const } } } : selection;
                set({ mode: "sessions", sessions: e.target.checked
                  ? [...selectedSessions, grant as unknown as T] : selectedSessions.filter((s) => idOf(s) !== sessionId) });
              }} />
            <span>
              <strong className="block [overflow-wrap:anywhere]">{display.heading}</strong>
              {display.unavailable === undefined ? <ProjectName project={session.project} labels={labels} />
                : project?.detail && <span className="org-meta block [overflow-wrap:anywhere]">{project.detail}</span>}
              <span className="org-meta flex min-w-0 flex-wrap gap-x-2 [overflow-wrap:anywhere]">
                {date ? <time dateTime={date.dateTime}>{date.label}</time> : <span>{picked.has(sessionId) ? "Previously selected" : "Session date unavailable"}</span>}
                {display.unavailable && <span>{display.unavailable}</span>}
                {showSessionIds
                  ? <code aria-hidden="true">{sessionId}</code>
                  : title && (!date || (timestampCounts.get(timeKey) ?? 0) > 1) && <code aria-hidden="true">{sessionId.slice(0, 8)}…{sessionId.slice(-8)}</code>}
                <span className="sr-only">{sessionId}</span>
              </span>
            </span>
          </label>;
        })}
        </div>
        {sessionRows.length > 0 && <div className="org-actions">
          <button type="button" className="btn-outline btn-row-level" aria-pressed={showSessionIds} onClick={() => setShowSessionIds(!showSessionIds)}>
            Show full session IDs
          </button>
        </div>}
        </>
      )}
      {value.mode !== "none" && <div className="grid gap-2 border-t border-[var(--color-border)] pt-3">
        <span className="font-medium">What to observe</span>
        {([
          ["learnFromMe", "Learn from me", "Notice how you give instructions and correct the work."],
          ["followWork", "Follow the work", "Track what the agent reports, even when you don’t reply. Its decisions aren’t treated as yours."],
        ] as const).map(([key, title, detail]) => <label className="org-choice sw-switch-row" key={key}>
          <input type="checkbox" className="sw-switch" checked={focus[key]} aria-label={title}
            onChange={(event) => onFocusChange({ ...focus, [key]: event.target.checked })} />
          <span><span className="block font-medium">{title}</span><span className="org-meta block">{detail}</span></span>
        </label>)}
        {!focus.learnFromMe && !focus.followWork && <p role="alert">Choose at least one option or turn off observation for {label}.</p>}
      </div>}
    </AssistantFormGroup>
  );
}

export function ObservationSourceFields({ value, set, assistant, watcherFolders, historyReady = false, onHistoryPending }: {
  value: ObservationSources; set: (value: ObservationSources) => void; assistant?: string; watcherFolders?: WatcherReadFolders; historyReady?: boolean; onHistoryPending?: (pending: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const [session, setSession] = useState<string>();
  const id = useId();
  const registry = useProjects();
  function preferences(client: "claude" | "codex") {
    return {
      focus: value.modes?.[client] ?? { learnFromMe: true, followWork: false },
      onFocusChange: (next: ObservationMode) => set({ ...value, modes: { ...value.modes, [client]: next } }),
    };
  }
  function updateSource(next: ObservationSources, client: "claude" | "codex") {
    if (next[client].mode === "none" && next.modes) {
      next.modes = { ...next.modes };
      delete next.modes[client];
      if (!Object.keys(next.modes).length) delete next.modes;
    }
    set(next);
  }
  const valid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(search.trim());
  const catalog = useObservationCatalogue(["org-observation-catalog", assistant, session, watcherFolders],
    (page, signal) => watcherFolders === undefined ? fetchObservationCatalog(session, assistant, page, signal)
      : previewWatcherSources(watcherFolders, session, signal, page));
  const current = catalog.current;
  const [historyLookup, setHistoryLookup] = useState<HistoryLookup>();
  const exactMatches = current ? [
    ...current.claude.filter((row) => row.sessionId === session).map((row) => ({ client: "claude" as const, title: row.title })),
    ...current.codex.filter((row) => row.threadId === session).map((row) => ({ client: "codex" as const, title: row.title })),
  ] : [];
  const olderLookup = historyReady && session && current && !catalog.isFetching && !exactMatches.some((row) => row.title)
    ? { session, client: exactMatches.length === 1 ? exactMatches[0]?.client : undefined } : undefined;
  const projectPaths = new Set(current?.projects ?? []);
  for (const item of [...(current?.claude ?? []), ...(current?.codex ?? [])]) projectPaths.add(item.project);
  for (const source of [value.claude, value.codex]) {
    if (source.mode === "projects") for (const project of source.projects) projectPaths.add(project);
    if (source.mode === "sessions") for (const item of source.sessions) projectPaths.add(item.project);
  }
  const labels = observationProjectLabels([...projectPaths], Array.isArray(registry.data) ? registry.data : []);
  return (
    <div className="grid min-w-0 gap-3">
      <p className="org-muted">{watcherFolders === undefined
        ? "Observation is independent for each assistant. Choosing a source grants no folders. The assistant can observe only sources within its saved read folders."
        : "Only sources in the folders you allow above are shown. Choose at least one to observe."}</p>
      {watcherFolders === undefined && assistant === undefined && current?.protectedProjects?.length ? <p className="org-muted">To pick individual sessions from a protected project, grant its folder and save the assistant first. Then manage its observation access.</p> : null}
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={id} className="org-field flex-[1_1_14rem]">
          Find by full session ID
          <input id={id} type="search" className="org-control" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <div className="org-actions">
          <button type="button" className="btn-outline btn-row-level" disabled={!valid || catalog.isFetching} onClick={() => setSession(search.trim())}>Find session</button>
          {session !== undefined && <button type="button" className="btn-outline btn-row-level" onClick={() => { setSearch(""); setSession(undefined); }}>Show recent sessions</button>}
        </div>
      </div>
      {olderLookup && <HistoryLookupFallback lookup={olderLookup} found={exactMatches.length > 0} open={setHistoryLookup} />}
      {catalog.isFetching && <p role="status">{session ? "Checking this session ID…" : "Checking available sources…"}</p>}
      <div className="org-actions">
        <button type="button" className="btn-outline btn-row-level" disabled={catalog.isFetching}
          onClick={() => void catalog.refresh()}>Refresh sessions</button>
        {(catalog.isError || current?.incomplete === true) &&
          <p role="status">{catalog.isError ? "Available sources could not be listed." : "The source list is incomplete."}</p>}
      </div>
      {catalog.hasNextPage && <button type="button" className="btn-outline self-start" disabled={catalog.isFetching}
        onClick={() => void catalog.fetchNextPage()}>Load older sessions</button>}
      {catalog.changed && <p role="status">The list changed. Refresh sessions to continue.</p>}
      <p className="org-muted">Select up to 32 sessions per client. {OBSERVATION_TITLE_HELP}</p>
      <SourceFields label="Claude Code" historyReady={historyReady} value={value.claude} {...preferences("claude")} set={(claude) => updateSource({ ...value, claude }, "claude")} projects={current?.projects ?? []} labels={labels}
        sessions={current?.claude ?? []} idOf={(session) => session.sessionId} />
      <SourceFields label="Codex" historyReady={historyReady} value={value.codex} {...preferences("codex")} set={(codex) => updateSource({ ...value, codex }, "codex")} projects={current?.projects ?? []} labels={labels}
        sessions={current?.codex ?? []} idOf={(session) => session.threadId} />
      {historyReady && assistant !== undefined && <ObservationHistoryFields value={value} set={set} scope={{ assistant }} seed={historyLookup} onPending={onHistoryPending}
        projects={new Map((current?.projects ?? []).map((project) => [project, labels.get(project)?.name ?? project]))} />}
    </div>
  );
}
