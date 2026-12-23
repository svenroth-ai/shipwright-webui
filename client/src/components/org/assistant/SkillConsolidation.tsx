import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { ApiError, decodeApiError } from "../../../lib/externalApi";
import { ORG_API } from "../../../lib/orgApi";
import { FormDialog } from "../../common/FormDialog";

type Scope = "personal" | "shared";
type Lesson = { decision: string; hash: string };
type Request =
  | { action: "consolidation-status"; scope: Scope; after?: string }
  | { action: "consolidation-prepare"; scope: Scope; lessons: Lesson[] }
  | { action: "consolidation-activate"; scope: Scope; token: string; reviewed: true }
  | { action: "consolidation-rollback"; scope: Scope; token: string }
  | { action: "consolidation-retire"; scope: Scope; token: string; rule: number; reviewed: true };
type Rule = {
  instruction: string; decisions: string[];
  examples: { decision: string; situation: string; expected: string }[];
  step?: { name: string; code: string; tests: { input: string; expected: string }[] };
};
type View = {
  scope: Scope; available: (Lesson & { text: string })[]; next?: string; message?: string;
  active: { token: string; valid: boolean; rules: number; unavailable: { index: number; decisions: string[] }[] }[];
  draft?: { token: string; rules: Rule[]; outstanding: { reason: string; kind: string; decisions: string[] }[]; audit?: string };
};

const secondary = "btn-outline btn-row-level";
const preview = "max-h-48 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]";
async function consolidation(id: string, skill: string, request: Request) {
  const result = await fetch(ORG_API + "/leads/" + encodeURIComponent(id) + "/skill/evolve", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!result.ok) throw await decodeApiError(result);
  const payload = await result.json();
  if (payload?.skill !== skill || payload.consolidation?.scope !== request.scope || !Array.isArray(payload.affected)) {
    throw new ApiError("leadwright_reply_invalid", 502, {});
  }
  return payload as { affected: string[]; consolidation: View };
}

export function SkillConsolidation({ id, skill }: { id: string; skill: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={secondary} type="button" onClick={() => setOpen(true)}>Improve from confirmed learnings</button>
    {open && <ConsolidationDialog id={id} skill={skill} close={() => setOpen(false)} />}
  </>;
}

function ConsolidationDialog({ id, skill, close }: { id: string; skill: string; close: () => void }) {
  const chart = useOrgChart();
  const [scope, setScope] = useState<Scope>("personal");
  const [selected, setSelected] = useState<Lesson[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [undo, setUndo] = useState(false);
  const [retire, setRetire] = useState<string>();
  const command = useMutation({
    mutationFn: (request: Request) => consolidation(id, skill, request), retry: false, networkMode: "always",
    onSuccess: () => { setReviewed(false); setUndo(false); setRetire(undefined); },
  });
  const view = command.data?.consolidation;
  const owners = command.data?.affected.map((owner) => chart.data?.leads[owner]?.name ?? "");
  const audienceKnown = !!owners?.length && owners.every(Boolean) && !chart.isError && !chart.isFetching;
  const draft = view?.draft;
  const last = view?.active.at(-1);
  const busy = command.isPending;
  const read = (after?: string) => command.mutate({ action: "consolidation-status", scope, ...(after ? { after } : {}) });
  return <FormDialog open fit ground="leadwright" onOpenChange={(next) => { if (!next && !busy) close(); }}
    testId="skill-consolidation" title="Improve from confirmed learnings"
    subtitle="Choose guidance to review together. You decide what takes effect."
    sheetClassName="lw-task-form" className="lw-task-form skill-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(38rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl shadow-xl">
    <div className="skill-review min-h-0 content-start overflow-y-auto [overflow-wrap:anywhere]">
      <label className="grid gap-1">Who will use this guidance?
        <select className="org-control w-full" value={scope} disabled={busy} onChange={(event) => {
          setScope(event.target.value === "shared" ? "shared" : "personal");
          setSelected([]); setReviewed(false); setUndo(false); setRetire(undefined); command.reset();
        }}><option value="personal">Only this assistant</option><option value="shared">Assistants using this skill</option></select>
      </label>
      {scope === "shared" && <p>Shared suggestions use the selected personal learnings as guidance for every listed assistant. External skill users are unaffected.</p>}
      {!view && !busy && <button className={secondary} type="button" onClick={() => read()}>Find confirmed learnings</button>}
      {busy && <p role="status">{command.variables?.action === "consolidation-prepare" ? "Preparing the suggestion and prompt review…" : "Checking skill guidance…"}</p>}
      {command.isError && <p role="alert">{command.error instanceof ApiError && command.error.code === "skill_evolution_unavailable"
        ? "Update Leadwright to review these learnings together."
        : "The action couldn’t be confirmed. Find confirmed learnings again to check what is in use."}</p>}
      {view?.message && <p role="status">{view.message}</p>}
      {view && audienceKnown && <p>Applies to <strong>{owners?.join(", ")}</strong> in new managed sessions.</p>}
      {view?.available.length === 0 && command.variables?.action === "consolidation-status" && !view.next && <p>No confirmed learnings with available evidence on this page.</p>}
      {!!view?.available.length && <fieldset className="grid min-w-0">
        <legend>Choose up to six learnings</legend>
        {view.available.map(({ decision, hash, text }) => {
          const checked = selected.some((row) => row.decision === decision && row.hash === hash);
          return <label key={decision} className="flex min-h-11 items-start gap-2 py-2">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked} disabled={busy || (!checked && selected.length >= 6)}
              onChange={() => setSelected(checked ? selected.filter((row) => row.decision !== decision) : [...selected.filter((row) => row.decision !== decision), { decision, hash }])} />
            <span>{text}</span>
          </label>;
        })}
      </fieldset>}
      {view?.next && <button type="button" className={secondary} disabled={busy} onClick={() => read(view.next)}>More learnings</button>}
      {view && selected.length > 0 && command.variables?.action === "consolidation-status" && <>
        <p>{selected.length} selected. Claude prepares and reviews the suggestion using up to USD 1 of this assistant’s estimated budget.</p>
        <button type="button" className="btn-primary" disabled={busy || !audienceKnown}
          onClick={() => command.mutate({ action: "consolidation-prepare", scope, lessons: selected })}>Prepare suggestion</button>
      </>}
      {draft && <section className="grid min-w-0 gap-2" aria-label="Suggested guidance">
        <h3>Review the suggested guidance</h3>
        {draft.rules.map((rule) => <section className="grid min-w-0 gap-2" key={rule.decisions.join(",")}>
          <p className="font-semibold">{rule.instruction}</p>
          <ul className="list-disc ps-5">{rule.examples.map((example) => <li key={example.decision}>
            <p>{example.situation}</p><p>Expected: {example.expected}</p>
            <details><summary className="min-h-11 content-center">Learning reference</summary><p>{example.decision}</p></details>
          </li>)}</ul>
          {rule.step && <details><summary className="min-h-11 content-center">View step and exact tests</summary>
            <pre className={preview}>{rule.step.code}</pre>
            <ul>{rule.step.tests.map((test, index) => <li key={index}>
              <p>Input: {test.input}</p><p>Expected: {test.expected}</p>
            </li>)}</ul>
          </details>}
        </section>)}
        {draft.outstanding.length > 0 && <div role="status">
          <p>This suggestion needs a decision before it can be used.</p>
          <ul className="list-disc ps-5">{draft.outstanding.map((issue, index) => <li key={index}>
            {issue.kind === "output-check" ? "Submission check: " : ""}{issue.reason}
            <details><summary className="min-h-11 content-center">Learning references</summary><p>{issue.decisions.join(", ")}</p></details>
          </li>)}</ul>
          <p>Review the learning separately, then prepare a new selection.</p>
        </div>}
        {draft.audit && <details>
          <summary className="min-h-11 content-center">Prompt review</summary><pre className={preview}>{draft.audit}</pre>
        </details>}
        {draft.audit && draft.outstanding.length === 0 && <label className="flex min-h-11 items-start gap-2 py-2">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} />
          <span>I reviewed each example and approve this guidance for the listed assistants.</span>
        </label>}
        {draft.audit && draft.outstanding.length === 0 && <button className="btn-primary" type="button" disabled={busy || !reviewed || !audienceKnown}
          onClick={() => command.mutate({ action: "consolidation-activate", scope, token: draft.token, reviewed: true })}>Use this guidance</button>}
      </section>}
      {last && <section aria-label="Installed guidance" className="grid gap-2">
        <p>Reviewed changes recorded: {view?.active.reduce((total, version) => total + version.rules, 0)}</p>
        {view?.active.flatMap((version) => version.unavailable.map((rule) => {
          const key = version.token + ":" + rule.index;
          return <div key={key} className="grid gap-2">
            <p>This guidance is unavailable. Remove it to prepare a new suggestion from any learning that still has an available source.</p>
            <details><summary className="min-h-11 content-center">Affected learning references</summary>
              <ul>{rule.decisions.map((decision) => <li key={decision}>{decision}</li>)}</ul>
            </details>
            {retire === key ? <button type="button" className={secondary} disabled={busy || !audienceKnown}
              onClick={() => command.mutate({ action: "consolidation-retire", scope, token: version.token, rule: rule.index, reviewed: true })}>Confirm removal</button>
              : <button type="button" className={secondary} disabled={busy} onClick={() => setRetire(key)}>Remove unavailable guidance</button>}
          </div>;
        }))}
        {undo ? <>
          <p>Undo the latest activation for the listed assistants? The original learnings remain available.</p>
          <button type="button" className={secondary} disabled={busy || !audienceKnown}
            onClick={() => command.mutate({ action: "consolidation-rollback", scope, token: last.token })}>Confirm undo</button>
        </> : <button type="button" className={secondary} disabled={busy} onClick={() => setUndo(true)}>Undo latest activation</button>}
      </section>}
      <div className="org-actions">
        {view && <button type="button" className={secondary} disabled={busy} onClick={() => { setSelected([]); read(); }}>Check again</button>}
        <button type="button" className={secondary} disabled={busy} onClick={close}>Close</button>
      </div>
    </div>
  </FormDialog>;
}
