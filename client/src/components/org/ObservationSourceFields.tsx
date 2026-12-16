import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchObservationCatalog, type ObservationSources, type SourceChoice } from "../../lib/assistantWizardApi";
import { WrappedSelect } from "../common/WrappedSelect";

export const NO_OBSERVATION: ObservationSources = { claude: { mode: "none" }, codex: { mode: "none" } };
export function completeObservationChoice(sources: ObservationSources): boolean {
  return [sources.claude, sources.codex].every((value) => value.mode === "none" ||
    (value.mode === "projects" ? value.projects.length > 0 : value.sessions.length > 0));
}

type Session = { project: string };
const folder = (value: string): string => value.split(/[\\/]/).filter(Boolean).at(-1) ?? value;
const modes = {
  none: "None",
  sessions: "Only selected sessions",
  projects: "Entire selected projects, including future sessions",
};

function SourceFields<T extends Session>({ label, value, set, projects, sessions, idOf }: {
  label: string; value: SourceChoice<T>; set: (value: SourceChoice<T>) => void;
  projects: readonly string[]; sessions: readonly (T & { at: string })[]; idOf: (item: T) => string;
}) {
  const id = useId();
  function mode(next: string) {
    if (next === value.mode) return;
    if (next === "sessions") set({ mode: "sessions", sessions: [] });
    else if (next === "projects") set({ mode: "projects", projects: [] });
    else set({ mode: "none" });
  }
  const allProjects = value.mode === "projects" ? [...new Set([...value.projects, ...projects])] : [];
  const selectedSessions = value.mode === "sessions" ? value.sessions : [];
  const allSessions = new Map<string, T & { at?: string }>(sessions.map((session) => [idOf(session), session]));
  for (const session of selectedSessions) if (!allSessions.has(idOf(session))) allSessions.set(idOf(session), session);
  const picked = new Set(selectedSessions.map(idOf));
  return (
    <fieldset className="org-fieldset">
      <legend>{label}</legend>
      <label className="org-field" htmlFor={id}>
        Sessions to observe
        <WrappedSelect fill className="sw-select org-control" id={id} value={value.mode} selectedLabel={modes[value.mode]} onChange={(e) => mode(e.target.value)}>
          {Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </WrappedSelect>
      </label>
      {value.mode === "projects" && (
        <div className="org-choices" aria-label={`${label} projects`}>
          {allProjects.length === 0 && <p>No projects are available.</p>}
          {allProjects.map((project) => <label key={project} className="org-choice sw-switch-row">
            <input type="checkbox" className="sw-switch" checked={value.projects.includes(project)}
              disabled={!value.projects.includes(project) && value.projects.length >= 32}
              onChange={(e) => set({ mode: "projects", projects: e.target.checked ? [...value.projects, project] : value.projects.filter((p) => p !== project) })} />
            <span>{project}</span>
          </label>)}
        </div>
      )}
      {value.mode === "sessions" && (
        <div className="org-choices" aria-label={`${label} sessions`}>
          {allSessions.size === 0 && <p>No sessions are available.</p>}
          {[...allSessions.entries()].map(([sessionId, session]) => <label key={sessionId} title={`${session.project} · ${sessionId}`} className="org-choice sw-switch-row">
            <input type="checkbox" className="sw-switch" checked={picked.has(sessionId)} disabled={!picked.has(sessionId) && picked.size >= 32}
              onChange={(e) => {
                const { at: _at, ...grant } = session;
                set({ mode: "sessions", sessions: e.target.checked
                  ? [...selectedSessions, grant as unknown as T] : selectedSessions.filter((s) => idOf(s) !== sessionId) });
              }} />
            <span>
              <span className="block font-medium">{folder(session.project)}</span>
              <span className="org-meta flex flex-wrap gap-x-2">
                <span>{session.at?.slice(0, 10) ?? "Previously selected"}</span>
                <code aria-hidden="true">{sessionId.slice(0, 8)}…{sessionId.slice(-8)}</code>
                <span className="sr-only">{sessionId}</span>
              </span>
            </span>
          </label>)}
        </div>
      )}
    </fieldset>
  );
}

export function ObservationSourceFields({ value, set }: { value: ObservationSources; set: (value: ObservationSources) => void }) {
  const [search, setSearch] = useState("");
  const [session, setSession] = useState<string>();
  const id = useId();
  const valid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(search.trim());
  const catalog = useQuery({ queryKey: ["org-observation-catalog", session], queryFn: () => fetchObservationCatalog(session), retry: false });
  const current = catalog.isError ? undefined : catalog.data;
  return (
    <div className="grid min-w-0 gap-3">
      <p className="org-muted">Observation is independent for each assistant. Only projects within the assistant's read folders can provide evidence.</p>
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
      {catalog.isPending && <p role="status">Checking available sources…</p>}
      {(catalog.isError || current?.incomplete === true) && <div className="org-actions">
        <p role="status">{catalog.isError ? "Available sources could not be listed." : "The source list is incomplete."}</p>
        <button type="button" className="btn-outline btn-row-level" disabled={catalog.isFetching} onClick={() => void catalog.refetch()}>Check again</button>
      </div>}
      <SourceFields label="Claude Code" value={value.claude} set={(claude) => set({ ...value, claude })} projects={current?.projects ?? []}
        sessions={current?.claude ?? []} idOf={(session) => session.sessionId} />
      <SourceFields label="Codex" value={value.codex} set={(codex) => set({ ...value, codex })} projects={current?.projects ?? []}
        sessions={current?.codex ?? []} idOf={(session) => session.threadId} />
    </div>
  );
}
