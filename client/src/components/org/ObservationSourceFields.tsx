import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchObservationCatalog, type ObservationSources, type SourceChoice } from "../../lib/assistantWizardApi";

export const NO_OBSERVATION: ObservationSources = { claude: { mode: "none" }, codex: { mode: "none" } };
export function completeObservationChoice(sources: ObservationSources): boolean {
  return [sources.claude, sources.codex].every((value) => value.mode === "none" ||
    (value.mode === "projects" ? value.projects.length > 0 : value.sessions.length > 0));
}

type Session = { project: string };
const folder = (value: string): string => value.split(/[\\/]/).filter(Boolean).at(-1) ?? value;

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
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend>{label}</legend>
      <label htmlFor={id}>Sessions to observe</label>
      <select id={id} value={value.mode} onChange={(e) => mode(e.target.value)}>
        <option value="none">None</option>
        <option value="sessions">Only selected sessions</option>
        <option value="projects">Entire selected projects, including future sessions</option>
      </select>
      {value.mode === "projects" && (
        <div className="flex max-h-52 flex-col gap-1 overflow-auto [&>*]:shrink-0" aria-label={`${label} projects`}>
          {allProjects.length === 0 && <p>No projects are available.</p>}
          {allProjects.map((project) => <label key={project} title={project} className="break-all">
            <input type="checkbox" checked={value.projects.includes(project)}
              disabled={!value.projects.includes(project) && value.projects.length >= 32}
              onChange={(e) => set({ mode: "projects", projects: e.target.checked ? [...value.projects, project] : value.projects.filter((p) => p !== project) })} />
            {" "}{project}
          </label>)}
        </div>
      )}
      {value.mode === "sessions" && (
        <div className="flex max-h-52 flex-col gap-1 overflow-auto [&>*]:shrink-0" aria-label={`${label} sessions`}>
          {allSessions.size === 0 && <p>No sessions are available.</p>}
          {[...allSessions.entries()].map(([sessionId, session]) => <label key={sessionId} title={session.project} className="break-words">
            <input type="checkbox" checked={picked.has(sessionId)} disabled={!picked.has(sessionId) && picked.size >= 32}
              onChange={(e) => {
                const { at: _at, ...grant } = session;
                set({ mode: "sessions", sessions: e.target.checked
                  ? [...selectedSessions, grant as unknown as T] : selectedSessions.filter((s) => idOf(s) !== sessionId) });
              }} />
            {" "}{folder(session.project)} · {session.at?.slice(0, 10) ?? "Previously selected"} · {sessionId}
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
    <div className="flex min-w-0 flex-col gap-3">
      <p>Observation is independent for each assistant. Only projects within the assistant's read folders can provide evidence.</p>
      <div className="flex flex-wrap gap-2">
        <label htmlFor={id}>Find by full session ID</label>
        <input id={id} type="search" className="wz-input" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className="btn-outline" disabled={!valid || catalog.isFetching} onClick={() => setSession(search.trim())}>Find session</button>
        {session !== undefined && <button type="button" className="btn-outline" onClick={() => { setSearch(""); setSession(undefined); }}>Show recent sessions</button>}
      </div>
      {catalog.isPending && <p role="status">Checking available sources…</p>}
      {(catalog.isError || current?.incomplete === true) && <p role="status">
        {catalog.isError ? "Available sources could not be listed." : "The source list is incomplete."}{" "}
        <button type="button" className="aw-link" disabled={catalog.isFetching} onClick={() => void catalog.refetch()}>Check again</button>
      </p>}
      <SourceFields label="Claude Code" value={value.claude} set={(claude) => set({ ...value, claude })} projects={current?.projects ?? []}
        sessions={current?.claude ?? []} idOf={(session) => session.sessionId} />
      <SourceFields label="Codex" value={value.codex} set={(codex) => set({ ...value, codex })} projects={current?.projects ?? []}
        sessions={current?.codex ?? []} idOf={(session) => session.threadId} />
    </div>
  );
}
