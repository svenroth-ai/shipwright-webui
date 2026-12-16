import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantKeys } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { improvementKey } from "../../../lib/skillImprovementApi";
import { skillEvolution, type EvolutionLearning, type EvolutionRequest, type EvolutionVersion, type EvolutionView } from "../../../lib/skillEvolutionApi";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { FormDialog } from "../../common/FormDialog";

const button = "btn-outline btn-row-level";
const mono = "max-h-64 overflow-auto whitespace-pre-wrap rounded border border-[var(--color-border)] p-2 [overflow-wrap:anywhere]";
type Action = "activate" | "rollback";

export function SkillEvolutionButton({ id, skill, learning }: { id: string; skill: string; learning?: EvolutionLearning }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={button} type="button" onClick={() => setOpen(true)}>
      {learning ? "Prepare skill change" : "Skill versions"}
    </button>
    {open && <SkillEvolutionDialog id={id} skill={skill} learning={learning} close={() => setOpen(false)} />}
  </>;
}

function VersionDetails({ version }: { version: EvolutionVersion }) {
  return <div className="grid min-w-0 gap-3 [overflow-wrap:anywhere]">
    <h3 className="font-semibold">{version.title}</h3>
    <p>{version.summary}</p>
    {version.changes.map((change) => <details key={change.path} className="org-fieldset">
      <summary className={button + " cursor-pointer"}>
        {change.path === "SKILL.md" ? "Compare SKILL.md" :
          change.before === null ? "Inspect added step script" : change.after === null ? "Inspect removed step script" : "Compare step script"}
      </summary>
      {change.path !== "SKILL.md" && <p className="mt-2 org-meta break-all">{change.path}</p>}
      <div className="mt-2 grid min-w-0 gap-3 md:grid-cols-2">
        <div className="min-w-0"><p className="font-medium">Before</p><pre className={mono}>{change.before ?? "File absent"}</pre></div>
        <div className="min-w-0"><p className="font-medium">After</p><pre className={mono}>{change.after ?? "File absent"}</pre></div>
      </div>
    </details>)}
    {version.checks.length > 0 && <div>
      <h4 className="font-medium">Checks reported by Leadwright</h4>
      <ul className="list-disc ps-5">{version.checks.map((check, index) => <li key={index}>{check}</li>)}</ul>
    </div>}
    {version.examples.length > 0 && <details>
      <summary className={button + " cursor-pointer"}>Inspect test examples</summary>
      <ol className="mt-2 list-decimal space-y-2 ps-5">{version.examples.map((example, index) => <li key={index}>
        <p>Input</p><pre className={mono}>{example.input}</pre>
        <p>Expected result</p><pre className={mono}>{example.expected}</pre>
      </li>)}</ol>
    </details>}
  </div>;
}

function SkillEvolutionDialog({ id, skill, learning, close }: {
  id: string; skill: string; learning?: EvolutionLearning; close: () => void;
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
        setReceipt(request.action === "activate" ? "Skill version activated." : "Previous skill version restored.");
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

  return <FormDialog open onOpenChange={(next) => { if (!next && !busy) close(); }}
    className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(46rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-[var(--surface-form,#f8f6f3)]"
    testId="skill-evolution" title={learning ? "Prepare a skill change" : "Skill versions"}
    subtitle="Review changes to the shared skill source. A draft has no effect until you activate it.">
    <div className="org-form min-h-0 overflow-y-auto">
      {learning && !view && !error && <div className="grid gap-3">
        <p>Preparing can cost up to USD 0.50 from this assistant’s budget. Leadwright shares this learning, the skill instructions and a limited set of related skill text with Claude.</p>
        <p>A new draft replaces the earlier draft for this skill. Preparation does not change the installed skill or grant tools or permissions.</p>
        <div><button type="button" className="btn-primary" disabled={busy}
          onClick={() => change.mutate({ action: "prepare", ...learning })}>Prepare draft</button></div>
      </div>}
      {!learning && !view && !error && !busy && <p>Load any prepared draft and the last installed version for this skill.</p>}
      {busy && <p role="status">{change.variables?.action === "prepare" && change.isPending ? "Preparing a draft…" : "Checking skill versions…"}</p>}
      {error && <p role="alert">{error instanceof ApiError && error.code === "skill_evolution_unavailable"
        ? "This Leadwright installation does not support skill versions."
        : "The result could not be confirmed. Load the current versions before taking another action."}</p>}
      {receipt && <p role="status">{receipt}</p>}
      {view?.message && <p role="status" className="[overflow-wrap:anywhere]">{view.message}</p>}
      {view && !view.draft && !view.current && !view.message && <p role="status">No draft or installed version is available.</p>}
      {view && (view.draft || view.current) && <div className="org-fieldset">
        <p>Affected assistants: {names(view.affected).map((name, index) => name ?? view.affected[index]).join(", ")}</p>
        <p className="org-meta">Anyone outside this organization who uses the same skill file is also affected. Changes do not grant tools or permissions.</p>
        {!known(view.affected) && <div className="org-actions"><p role="status">Confirm all affected assistant names before continuing.</p>
          <button type="button" className={button} disabled={chart.isFetching} onClick={() => void chart.refetch()}>Refresh assistant names</button></div>}
      </div>}
      {view?.draft && <section className="org-fieldset" aria-label="Prepared draft">
        <p className="org-meta">Prepared draft</p>
        <VersionDetails version={view.draft} />
        <div className="org-actions"><button type="button" className="btn-primary" disabled={busy || !known(view.affected)}
          onClick={() => confirm("activate", view.draft!, view.affected)}>Review activation</button></div>
      </section>}
      {view?.current && <section className="org-fieldset" aria-label="Installed version">
        <p className="org-meta">Last activated version. Only this activation can be rolled back.</p>
        <VersionDetails version={view.current} />
        <div className="org-actions"><button type="button" className={button} disabled={busy || !known(view.affected)}
          onClick={() => confirm("rollback", view.current!, view.affected)}>Review rollback</button></div>
      </section>}
      <div className="org-actions">
        <button type="button" className={button} disabled={busy} onClick={close}>Close</button>
        {(!learning || error || view) && <button type="button" className={button} disabled={busy} onClick={load}>Load current versions</button>}
      </div>
    </div>
    <ConfirmDialog open={decision !== undefined} testId="skill-evolution-confirm"
      title={decision?.action === "rollback" ? "Restore the previous skill version?" : "Activate this skill version?"}
      text={decision && <>{decision.version.title}. Affects <strong>{names(decision.affected).join(", ")}</strong> and any other users of the same skill file.</>}
      keepLabel="Cancel" confirmLabel={decision?.action === "rollback" ? "Roll back skill" : "Activate skill"}
      onKeep={() => setDecision(undefined)} onConfirm={() => {
        if (decision && !busy && known(decision.affected)) change.mutate({ action: decision.action, token: decision.version.token });
        setDecision(undefined);
      }} />
  </FormDialog>;
}
