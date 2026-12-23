import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantKeys } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { improvementKey } from "../../../lib/skillImprovementApi";
import { isReusableSkillVersion, skillEvolution, type EvolutionLearning, type EvolutionRequest, type EvolutionVersion, type EvolutionView } from "../../../lib/skillEvolutionApi";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { FormDialog } from "../../common/FormDialog";

const button = "btn-outline btn-row-level";
const mono = "max-h-64 overflow-auto whitespace-pre-wrap rounded border border-[var(--color-border)] p-2 [overflow-wrap:anywhere]";
type Action = "activate" | "rollback";

export function SkillEvolutionButton({ id, skill, learning, words }: { id: string; skill: string; words?: string | null; learning?: EvolutionLearning }) {
  const [open, setOpen] = useState(false);
  if (isReusableSkillVersion(skill)) return null;
  return <>
    <button className={button} type="button" onClick={() => setOpen(true)}>
      {learning ? "Improve skill" : "Skill changes"}
    </button>
    {open && <SkillEvolutionDialog id={id} skill={skill} learning={learning} words={words} close={() => setOpen(false)} />}
  </>;
}

function VersionDetails({ version }: { version: EvolutionVersion }) {
  const usesCode = version.changes.some(change => change.path !== "SKILL.md" && change.after !== null);
  return <div className="grid min-w-0 gap-2 [overflow-wrap:anywhere]">
    <div className="skill-outcome">
      <h3>{version.title}</h3>
      <p>{version.summary}</p>
      <p className="skill-method">{usesCode ? "Code handles this step." : "Only the instructions change."}</p>
    </div>
    {version.audit && <details>
      <summary className="min-h-11 cursor-pointer content-center">Prompt review</summary>
      <p className="skill-note">Review the findings before you decide. Creating another suggestion from the same learning takes this feedback into account.</p>
      <pre className={mono}>{version.audit}</pre>
    </details>}
    <details className="min-w-0">
      <summary className="min-h-11 cursor-pointer content-center font-medium">More details</summary>
      <div className="grid min-w-0 gap-2">
        {version.examples.length > 0 && <details>
          <summary className={button + " cursor-pointer"}>See examples</summary>
          <ol className="mt-2 grid gap-3">{version.examples.map((example, index) => <li key={index}>
            <p>Input</p><pre className={mono}>{example.input || "(empty)"}</pre>
            <p>Expected result</p><pre className={mono}>{example.expected || "(empty)"}</pre>
          </li>)}</ol>
        </details>}
        {version.changes.map((change) => <details key={change.path}>
          <summary className={button + " cursor-pointer"}>
            {change.path === "SKILL.md" ? "Compare instructions" : "View code"}
          </summary>
          {change.path !== "SKILL.md" && <p className="mt-2 org-meta break-all">{change.path}</p>}
          <div className={"mt-2 grid min-w-0 gap-3" + (change.before !== null && change.after !== null ? " md:grid-cols-2" : "")}>
            {change.before !== null && <div className="min-w-0"><p className="font-medium">Before</p><pre className={mono}>{change.before}</pre></div>}
            {change.after !== null && <div className="min-w-0"><p className="font-medium">After</p><pre className={mono}>{change.after}</pre></div>}
          </div>
        </details>)}
        {version.checks.length > 0 && <div>
          <h4 className="font-medium">Checks</h4>
          <ul className="list-disc ps-5">{version.checks.map((check, index) => <li key={index}>{check}</li>)}</ul>
        </div>}
      </div>
    </details>
  </div>;
}

function SkillEvolutionDialog({ id, skill, learning, words, close }: {
  id: string; skill: string; words?: string | null; learning?: EvolutionLearning; close: () => void;
}) {
  const cache = useQueryClient();
  const chart = useOrgChart();
  const [view, setView] = useState<EvolutionView>();
  const [receipt, setReceipt] = useState("");
  const [decision, setDecision] = useState<{ action: Action; version: EvolutionVersion; affected: string[] }>();
  const read = useMutation({
    mutationFn: () => resolve({ action: "status" }),
    retry: false, networkMode: "always", onSuccess: setView,
  });
  // Opening the history is a free read. Never prepare a paid suggestion on mount.
  const initialRead = useRef(false);
  const refresh = read.mutate;
  useEffect(() => {
    if (!learning && !initialRead.current) {
      initialRead.current = true;
      refresh();
    }
  }, [learning, refresh]);
  async function resolve(request: EvolutionRequest) {
    const result = await skillEvolution(id, request);
    if (result.skill !== skill) throw new ApiError("assistant_skill_changed", 409, {});
    return result;
  }
  const change = useMutation({
    mutationFn: resolve, retry: false, networkMode: "always",
    onMutate: () => setReceipt(""),
    onSuccess: (fresh, request) => {
      setView(fresh);
      if (request.action === "activate" || request.action === "rollback") {
        setReceipt(request.action === "activate" ? "Skill updated." : "Last change undone.");
        cache.removeQueries({ queryKey: ["org", "assistant-skill"] });
        void cache.invalidateQueries({ queryKey: assistantKeys.overview(id).slice(0, -1) });
        void cache.invalidateQueries({ queryKey: improvementKey(id).slice(0, -1),
          predicate: (query) => query.queryKey[3] !== "assess" });
      }
    },
    onError: () => setView(undefined),
  });

  const busy = read.isPending || change.isPending;
  const error = change.error ?? read.error;
  const names = (owners: string[]) => owners.map((owner) => chart.data?.leads[owner]?.name);
  const known = (owners: string[]) => !chart.isError && !chart.isFetching && names(owners).every(Boolean);
  const load = () => { setView(undefined); setReceipt(""); change.reset(); read.mutate(); };
  const confirm = (action: Action, version: EvolutionVersion, affected: string[]) => {
    setDecision({ action, version, affected });
  };

  const audience = (owners: string[]) => names(owners).join(", ");
  const preparing = learning && !view && !error;
  const undo = decision?.action === "rollback";
  const showOwners = view && (view.draft || view.current);
  const closeButton = <button type="button" className={button} disabled={busy} onClick={close}>Close</button>;
  return <FormDialog ground="leadwright" open fit onOpenChange={(next) => { if (!next && !busy) close(); }}
    className="skill-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(38rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-white shadow-xl"
    testId="skill-evolution" title={preparing ? "Improve this skill" : view?.draft ? "Suggested change" : "Skill changes"}
    subtitle={preparing ? "See how this learning could improve the way your assistant works." :
      view?.draft ? "You decide whether to use this change." : "Changes take effect in new sessions."}>
    <div className="skill-review min-h-0 content-start overflow-y-auto [overflow-wrap:anywhere]" data-confirming={!!decision}>
      {preparing && <div className="grid gap-3">
        {words && <blockquote className="skill-outcome max-h-32 overflow-auto">{words}</blockquote>}
        <p>The suggestion and prompt review each use up to USD 0.50 of this assistant’s budget (USD 1 total, estimated).</p>
        <p className="skill-note">A new suggestion replaces any earlier draft. Your skill stays the same until you approve the change.</p>
        <details>
          <summary className="min-h-11 cursor-pointer content-center font-medium">How does it work?</summary>
          <p>Claude uses this learning, the skill’s instructions and relevant parts of its files to suggest an improvement.</p>
        </details>
        <div className="org-actions skill-footer justify-end">{closeButton}<button type="button" className="btn-primary" disabled={busy}
          onClick={() => change.mutate({ action: "prepare", ...learning })}>Create suggestion</button></div>
      </div>}
      {busy && <p role="status">{change.variables?.action === "prepare" && change.isPending ? "Preparing your suggestion…" : "Checking the skill…"}</p>}
      {error && <p role="alert">{error instanceof ApiError && error.code === "skill_evolution_unavailable"
        ? "This installation needs an update before you can change skills."
        : "We couldn’t confirm the change. Refresh to see what’s in use."}</p>}
      {receipt && <p role="status">{receipt}</p>}
      {view?.message && <p role="status">{view.message}</p>}
      {view && !view.draft && !view.current && !view.message && !receipt && <p role="status">No changes yet. You can suggest one from a learning.</p>}
      {view?.draft && <section className="grid min-w-0 gap-3" aria-label="Suggested change">
        <VersionDetails key={view.draft.token} version={view.draft} />
        {known(view.affected) && <p className="skill-audience">For <strong>{audience(view.affected)}</strong> and anyone else using this skill.</p>}
        <div className="org-actions skill-footer justify-end">{closeButton}<button type="button" className="btn-primary" disabled={busy || !view.draft.audit?.trim() || !known(view.affected)}
          onClick={() => confirm("activate", view.draft!, view.affected)}>Use this change</button></div>
      </section>}
      {view?.current && <details className="min-w-0" open={!view.draft}>
        <summary className="min-h-11 cursor-pointer content-center font-medium">In use now</summary>
        <section className="grid min-w-0 gap-3" aria-label="In use now">
          <VersionDetails key={view.current.token} version={view.current} />
          {known(view.affected) && <p className="skill-audience">Used by <strong>{audience(view.affected)}</strong> and anyone else using this skill.</p>}
          <p className="org-meta">You can undo only the last change.</p>
          <div><button type="button" className={button} disabled={busy || !known(view.affected)}
            onClick={() => confirm("rollback", view.current!, view.affected)}>Undo last change</button></div>
        </section>
      </details>}
      {showOwners && !known(view.affected) && <div className="org-actions">
        <p role="status">Checking which assistants use this skill.</p>
        <button type="button" className={button} disabled={chart.isFetching} onClick={() => void chart.refetch()}>Refresh assistant names</button></div>}
      {!preparing && !view?.draft && <div className="org-actions skill-footer justify-end">
        {closeButton}
        {(error || view?.message) && <button type="button" className={button} disabled={busy} onClick={load}>Refresh</button>}
      </div>}
    </div>
    <ConfirmDialog leadwright tone={undo ? "danger" : "primary"} open={decision !== undefined} testId="skill-evolution-confirm"
      title={undo ? "Undo the last change?" : "Update this skill?"}
      text={decision && <><strong className="skill-confirm-title">{decision.version.title}</strong>
        {audience(decision.affected)} and anyone else using this skill will {undo ? "go back to the previous way of working" : "use this change"} in new sessions.</>}
      keepLabel="Cancel" confirmLabel={undo ? "Undo change" : "Update skill"}
      onKeep={() => setDecision(undefined)} onConfirm={() => {
        if (decision && !busy && known(decision.affected)) change.mutate({ action: decision.action, token: decision.version.token });
        setDecision(undefined);
      }} />
  </FormDialog>;
}
