import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { assistantKeys } from "../../../lib/assistantApi";
import { ORG_CHART_QUERY_KEY, useOrgChart } from "../../../hooks/useOrgChart";
import { ApiError, decodeApiError } from "../../../lib/externalApi";
import { ORG_API } from "../../../lib/orgApi";
import { FormDialog } from "../../common/FormDialog";

type Scope = "personal" | "shared";
type Lesson = { decision: string; hash: string };
type Request =
  | { action: "consolidation-status"; scope: Scope; after?: string }
  | { action: "consolidation-prepare"; scope: Scope; lessons: Lesson[]; delivery?: "version" }
  | { action: "consolidation-activate"; scope: Scope; token: string; reviewed: true }
  | { action: "consolidation-version-rollback"; scope: Scope; token: string; reviewed: true }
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
  version?: { name: string; previous: string; token: string; valid: boolean };
  draft?: { token: string; comparison?: { name: string; before: string; after: string }; rules: Rule[]; outstanding: { reason: string; kind: string; decisions: string[] }[]; audit?: string };
};

const versionRefusals: Record<string, string> = {
  "managed-version-output-checks": "Review the current submission checks before switching skill versions.",
  "managed-version-overlay-active": "Undo the current managed-only guidance before assigning a reusable skill version.",
  "managed-version-dependencies": "This skill has files or settings that need separate review before it can be copied.",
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
  const cache = useQueryClient();
  const [scope, setScope] = useState<Scope>("personal");
  const [delivery, setDelivery] = useState<"managed" | "version">("managed");
  const [versionUndo, setVersionUndo] = useState(false);
  const [selected, setSelected] = useState<Lesson[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [undo, setUndo] = useState(false);
  const [retire, setRetire] = useState<string>();
  const command = useMutation({
    mutationFn: (request: Request) => consolidation(id, skill, request), retry: false, networkMode: "always",
    onSuccess: (result, request) => {
      setReviewed(false); setUndo(false); setRetire(undefined); setVersionUndo(false);
      if ((request.action === "consolidation-activate" && result.consolidation.version?.token === request.token) ||
          request.action === "consolidation-version-rollback") {
        for (const assistant of result.affected) {
          void cache.invalidateQueries({ queryKey: assistantKeys.page(assistant) });
          void cache.invalidateQueries({ queryKey: assistantKeys.overview(assistant) });
          void cache.invalidateQueries({ queryKey: assistantKeys.skill(assistant) });
        }
        void cache.invalidateQueries({ queryKey: ORG_CHART_QUERY_KEY });
        close();
      }
    },
  });
  const reason = command.error instanceof ApiError ? command.error.payload.reason : undefined;
  const errorNote = typeof reason === "string" && Object.hasOwn(versionRefusals, reason) ? versionRefusals[reason] : undefined;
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
        <MenuSelect aria-label="Who will use this guidance?" className="org-control w-full" value={scope} disabled={busy} onChange={nextValue => {
          setScope(nextValue === "shared" ? "shared" : "personal");
          setSelected([]); setReviewed(false); setUndo(false); setRetire(undefined); setVersionUndo(false); command.reset();
        }}><option value="personal">Only this assistant</option><option value="shared">Assistants using this skill</option></MenuSelect>
      </label>
      {scope === "shared" && <p>Shared suggestions use the selected personal learnings for every listed assistant. The original skill stays as it was.</p>}
      {!view && !busy && <button className={secondary} type="button" onClick={() => read()}>Find confirmed learnings</button>}
      {busy && <p role="status">{command.variables?.action === "consolidation-prepare" ? "Preparing the suggestion and prompt review…" : "Checking skill guidance…"}</p>}
      {command.isError && <p role="alert">{command.error instanceof ApiError && command.error.code === "skill_evolution_unavailable"
        ? "Update Leadwright to review these learnings together."
        : errorNote ?? "The action couldn’t be confirmed. Find confirmed learnings again to check what is in use."}</p>}
      {view?.message && <p role="status">{view.message}</p>}
      {view && audienceKnown && <p>Applies to <strong>{owners?.join(", ")}</strong> in new managed sessions.</p>}
      {view?.available.length === 0 && command.variables?.action === "consolidation-status" && !view.next && <p>No confirmed learnings with available evidence on this page.</p>}
      {!!view?.available.length && <fieldset className="grid min-w-0">
        <legend>Choose confirmed learnings</legend>
        {view.available.map(({ decision, hash, text }) => {
          const checked = selected.some((row) => row.decision === decision && row.hash === hash);
          return <label key={decision} className="flex min-h-11 items-start gap-2 py-2">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked} disabled={busy}
              onChange={() => setSelected(checked ? selected.filter((row) => row.decision !== decision) : [...selected.filter((row) => row.decision !== decision), { decision, hash }])} />
            <span>{text}</span>
          </label>;
        })}
      </fieldset>}
      {view?.next && <button type="button" className={secondary} disabled={busy} onClick={() => read(view.next)}>More learnings</button>}
      {view && selected.length > 0 && command.variables?.action === "consolidation-status" && <>
        <label className="grid gap-1">How should this be used?
          <MenuSelect aria-label="How should this be used?" className="org-control w-full" value={delivery} disabled={busy}
            onChange={nextValue => setDelivery(nextValue === "version" ? "version" : "managed")}>
            <option value="managed">Guidance in Leadwright sessions</option>
            <option value="version">Create and assign a reusable skill version</option>
          </MenuSelect>
        </label>
        {delivery === "version" && <p>This prepares a separate skill file. The listed assistants switch only after you review and confirm. Copies outside Leadwright cannot be recalled.</p>}
        <p>{selected.length} selected. Claude prepares and reviews the suggestion using up to USD 1 of this assistant’s estimated budget.</p>
        <button type="button" className="btn-primary" disabled={busy || !audienceKnown}
          onClick={() => command.mutate({ action: "consolidation-prepare", scope, lessons: selected, ...(delivery === "version" ? { delivery } : {}) })}>Prepare suggestion</button>
      </>}
      {draft && <section className="grid min-w-0 gap-2" aria-label="Suggested guidance">
        <h3>{draft.comparison ? "Review the new skill version" : "Review the suggested guidance"}</h3>
        {draft.comparison && <>
          <p>The approved change will be saved as a separate skill version and assigned to the listed assistants.</p>
          <details><summary className="min-h-11 content-center">Compare skill instructions</summary>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="min-w-0"><p>Before</p><pre className={preview}>{draft.comparison.before}</pre></div>
              <div className="min-w-0"><p>After</p><pre className={preview}>{draft.comparison.after}</pre></div>
            </div>
          </details>
        </>}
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
          onClick={() => command.mutate({ action: "consolidation-activate", scope, token: draft.token, reviewed: true })}>{draft.comparison ? "Save and assign version" : "Use this guidance"}</button>}
      </section>}
      {view?.version && <section aria-label="Installed skill version" className="grid gap-2">
        <p>{view.version.valid ? "A reusable skill version is assigned." : "This skill version is unavailable. Restore its previous assignment to continue."}</p>
        {versionUndo ? <>
          <p>Restore the previous skill for the listed assistants?</p>
          <button type="button" className={secondary} disabled={busy || !audienceKnown}
            onClick={() => command.mutate({ action: "consolidation-version-rollback", scope, token: view.version!.token, reviewed: true })}>Confirm restore</button>
        </> : <button type="button" className={secondary} disabled={busy} onClick={() => setVersionUndo(true)}>Restore previous skill</button>}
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
