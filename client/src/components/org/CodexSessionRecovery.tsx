import { MenuSelect } from "../common/MenuSelect";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { controlCodexSession, wizardErrorText, type CodexObservation, type CodexSessionControlRequest, type ObservationSources } from "../../lib/assistantWizardApi";

function sessionName(session: CodexObservation) {
  const project = session.project.split(/[\\/]/).filter(Boolean).at(-1) ?? "Project";
  return `${session.history?.alias ?? project} · ${session.threadId.slice(-8)}`;
}

export function CodexSessionRecovery({ id, sources, revision }: { id: string; sources: ObservationSources | null; revision: number }) {
  const [selected, setSelected] = useState("");
  const eligible = sources?.modes?.codex?.learnFromMe !== false && sources?.codex.mode === "sessions" ? sources.codex.sessions : [];
  const session = eligible.find(({ threadId }) => threadId === selected);
  if (!eligible.length) return <p>Save an individually selected Codex session with Learn from me enabled to use session recovery.</p>;
  return (
    <div className="grid min-w-0 gap-3">
      <h3 className="font-semibold">Recover a Codex session</h3>
      <label className="grid gap-2">
        <span>Saved session</span>
        <MenuSelect aria-label="Saved session" className="org-control w-full" value={selected} onChange={nextValue => setSelected(nextValue)}>
          <option value="">Choose a session</option>
          {eligible.map((row) => <option value={row.threadId} key={row.threadId}>{sessionName(row)}</option>)}
        </MenuSelect>
      </label>
      {session && <SessionControls key={session.threadId} id={id} thread={session.threadId} revision={revision} />}
    </div>
  );
}

function SessionControls({ id, thread, revision }: { id: string; thread: string; revision: number }) {
  const query = useQueryClient();
  const [folders, setFolders] = useState<string[]>([]);
  const [confirmReplay, setConfirmReplay] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const check = useMutation({
    mutationFn: () => controlCodexSession(id, thread, { action: "inspect" }),
    onSuccess: (view) => {
      if (view.result === "inspected") setFolders(view.selected);
      setConfirmReplay(false);
    },
    retry: false, gcTime: 0,
  });
  const apply = useMutation({
    mutationFn: (request: CodexSessionControlRequest) => controlCodexSession(id, thread, request),
    onSuccess: (view) => {
      setConfirmReplay(false);
      setConfirmRemoval(false);
      void query.invalidateQueries({ queryKey: ["org", "observation-status", id] });
      void query.invalidateQueries({ queryKey: ["org-observation-scope", id] });
      if (view.result === "queued" || view.result === "saved") check.mutate();
    },
    retry: false, gcTime: 0,
  });
  const inspected = !check.isPending && check.data?.result === "inspected" ? check.data : undefined;
  const options = inspected ? [...new Set([...inspected.candidates, ...inspected.selected])] : [];
  const busy = check.isPending || apply.isPending;
  const edited = inspected !== undefined && (folders.length !== inspected.selected.length || folders.some((folder) => !inspected.selected.includes(folder)));
  return (
    <>
      <div className="org-actions min-w-0 flex-wrap">
        <button type="button" className="btn-outline btn-row-level max-w-full whitespace-normal" disabled={busy}
          onClick={() => { apply.reset(); check.mutate(); }}>{check.isPending ? "Checking session…" : "Check this session"}</button>
      </div>
      {check.isError && <>
        <p role="alert">Leadwright could not verify this session. Check its original project access and try again.</p>
        {confirmRemoval && <p>Remove this session’s additional folder access? The original project access stays in place.</p>}
        <div className="org-actions min-w-0 flex-wrap">{confirmRemoval ? <>
          <button type="button" className="btn-outline btn-row-level max-w-full whitespace-normal" disabled={busy} onClick={() => setConfirmRemoval(false)}>Cancel</button>
          <button type="button" className="btn-primary max-w-full whitespace-normal" disabled={busy} onClick={() =>
            apply.mutate({ action: "save-folders", folders: [], revision })}>Confirm removal</button>
        </> : <button type="button" className="btn-outline btn-row-level max-w-full whitespace-normal" disabled={busy}
          onClick={() => setConfirmRemoval(true)}>Remove added folders</button>}</div>
      </>}
      {(check.data?.result === "unsupported" || apply.data?.result === "unsupported") && <p>Update Leadwright to use session recovery.</p>}
      {apply.isError && <p role="alert">{wizardErrorText(apply.error, true, "Check this session again")}</p>}
      {apply.data?.result === "queued" && <p role="status">Re-review requested. See Observation sources for progress.</p>}
      {apply.data?.result === "saved" && <p role="status">Working folders saved for this session.</p>}
      {inspected && <>
        <section className="org-fieldset grid min-w-0 gap-2">
          <h4 className="font-semibold">Additional working folders</h4>
          <p>Allow human messages recorded in these exact folders for this session only. This gives the assistant no file access and includes no assistant replies.</p>
          {inspected.incomplete && <p>Some inputs could not be verified. Results may be incomplete.</p>}
          {options.length === 0 && <p>No additional eligible folders were found. Protected folders need the usual project approval.</p>}
          {options.map((folder) => (
            <label className="org-choice min-w-0" key={folder}>
              <input type="checkbox" checked={folders.includes(folder)}
                disabled={busy || (!folders.includes(folder) && (folders.length >= 8 || !inspected.candidates.includes(folder)))}
                onChange={(event) => setFolders(event.target.checked ? [...folders, folder] : folders.filter((entry) => entry !== folder))} />
              <span className="[overflow-wrap:anywhere]">{folder}{!inspected.candidates.includes(folder) && " (no longer available)"}</span>
            </label>
          ))}
          {edited && <div className="org-actions min-w-0 flex-wrap">
            <button type="button" className="btn-primary max-w-full whitespace-normal" disabled={busy || apply.isError}
              onClick={() => apply.mutate({ action: "save-folders", revision: inspected.revision, folders })}>Confirm folders</button>
          </div>}
        </section>
        <section className="org-fieldset grid gap-2">
          <h4 className="font-semibold">Review from the beginning</h4>
          <p>Re-review eligible human messages in this session, including earlier reviews. Other sessions and existing learnings stay in place. The assistant’s budget still applies.</p>
          {inspected.replayActive ? <p role="status">A re-review is already in progress. See Observation sources.</p> :
            confirmReplay ? <div className="org-actions min-w-0 flex-wrap">
              <button type="button" className="btn-outline btn-row-level max-w-full whitespace-normal" disabled={busy} onClick={() => setConfirmReplay(false)}>Cancel</button>
              <button type="button" className="btn-primary max-w-full whitespace-normal" disabled={busy || edited || apply.isError}
                onClick={() => apply.mutate({ action: "replay", revision: inspected.revision })}>Confirm re-review</button>
            </div> : <div className="org-actions min-w-0 flex-wrap"><button type="button" className="btn-outline btn-row-level max-w-full whitespace-normal"
              disabled={busy || edited || apply.isError} onClick={() => setConfirmReplay(true)}>Review this session again</button></div>}
        </section>
      </>}
    </>
  );
}
