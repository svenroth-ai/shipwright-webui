import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantKeys } from "../../../lib/assistantApi";
import { learningKeys } from "../../../lib/learningsApi";
import { ApiError } from "../../../lib/externalApi";
import {
  improvementKey, skillImprovement, type ImprovementScope, type ImprovementSuggestion,
  type ImprovementTarget, type ImprovementWrite,
} from "../../../lib/skillImprovementApi";
import { ConfirmDialog } from "../../common/ConfirmDialog";

const button = "btn-outline btn-row-level";
const kinds = {
  code: "Output check", guidance: "Personal guidance", intent: "Clarify the job",
  approval: "Approval step", review: "Needs separate review",
};
const driftText = {
  "skill-edited": "The skill text changed.",
  "skill-replaced": "This assistant now uses a different skill.",
  "owners-changed": "The shared check still covers only the assistants originally approved.",
};
const skillTarget = { source: "skill" } as const;

function errorMessage(err: unknown) {
  if (err instanceof ApiError) {
    if (err.status === 409 || err.status === 412) return "The skill, learning or affected assistants changed. Read a fresh preview.";
    if (err.status === 404 || err.status === 503) return "Skill improvements are unavailable. Check the Leadwright installation in Settings.";
  }
  return "Could not load skill improvements. Try again.";
}

export function SkillImprovements({ id, initiallyOpen }: { id: string; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <div className="org-row flex flex-col items-start gap-2">
    <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Close skill improvements" : "Explore skill improvements"}
    </button>
    {open && <ImprovementPanel id={id} target={skillTarget} />}
  </div>;
}

export function LearningImprovement({ id, line, hash }: { id: string; line: number; hash: string }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !anchor.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(anchor.current);
    return () => observer.disconnect();
  }, [seen]);
  return <div ref={anchor} className="min-h-px min-w-0 basis-full">
    {seen && <ImprovementPanel id={id} target={{ source: "learning", line, hash }} />}
  </div>;
}

function ImprovementPanel({ id, target }: { id: string; target: ImprovementTarget }) {
  const qc = useQueryClient();
  const org = useOrgChart();
  const [scope, setScope] = useState<ImprovementScope>("personal");
  const [declined, setDeclined] = useState<string[]>([]);
  const [decision, setDecision] = useState<{ request: ImprovementWrite; affected: string[]; title: string } | null>(null);
  const [receipt, setReceipt] = useState("");
  const skill = target.source === "skill";
  const key = improvementKey(id);
  const preview = useQuery({
    queryKey: [...key, "preview", target, scope],
    queryFn: ({ signal }) => skillImprovement(id, { action: "preview", ...target, scope }, signal),
    retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  });
  const status = useQuery({
    queryKey: [...key, "status"],
    queryFn: ({ signal }) => skillImprovement(id, { action: "status" }, signal),
    enabled: skill && preview.isError,
    retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  });
  const update = useMutation({
    mutationFn: (request: ImprovementWrite) => skillImprovement(id, request),
    onMutate: () => setReceipt(""),
    onSuccess: async (view, request) => {
      qc.setQueryData([...key, "status"], view);
      setReceipt(request.action === "undo" ? "Improvement undone." : "Improvement applied.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: key.slice(0, -1) }),
        qc.invalidateQueries({ queryKey: assistantKeys.overview(id) }),
      ]);
    },
  });
  const recovering = update.isError;
  const busy = update.isPending || recovering || preview.isFetching || status.isFetching;
  const displayName = (owner: string) => org.data?.leads[owner]?.name;
  const names = (ids: string[]) => ids.map((owner) => displayName(owner) ?? "Unavailable assistant (" + owner + ")").join(", ");
  const affected = preview.data?.affected ?? [];
  const ownersKnown = affected.every((owner) => Boolean(displayName(owner))) && !org.isError;
  const canShare = Object.values(org.data?.leads ?? {}).filter((owner) => owner.skill === preview.data?.skill).length > 1;
  const suggestions = preview.isError ? [] : preview.data?.suggestions ?? [];
  const currentPreview = preview.isSuccess ? preview.data : undefined;
  const currentStatus = status.isSuccess ? status.data : undefined;
  const currentView = currentStatus && (!currentPreview || status.dataUpdatedAt > preview.dataUpdatedAt)
    ? currentStatus : currentPreview;
  const active = skill ? currentView?.active ?? [] : [];
  const identity = (s: ImprovementSuggestion) => JSON.stringify([s.scope, s.kind, s.line, s.hash, s.title, s.token]);
  const apply = (suggestion: ImprovementSuggestion) => {
    if (!suggestion.token || busy || (suggestion.scope === "shared" && !ownersKnown)) return;
    const request = { action: "apply", source: suggestion.source, line: suggestion.line, hash: suggestion.hash,
      scope: suggestion.scope, token: suggestion.token } as const;
    if (request.scope === "shared") setDecision({ request, affected, title: suggestion.title });
    else update.mutate(request);
  };
  const recover = async () => {
    const state = await status.refetch();
    if (state.isError) return;
    if (!skill) await qc.invalidateQueries({ queryKey: learningKeys.list(id) });
    const current = await preview.refetch();
    if (current.isError) return;
    update.reset();
    setReceipt("Current improvements checked. Review the latest preview before applying.");
  };
  const held = decision;
  return <div className="grid w-full min-w-0 gap-2" data-testid={skill ? "skill-improvements" : "learning-improvement"}>
    {skill && <p className="org-meta">See what would change and who it would affect.</p>}
    {preview.isPending && <p className="org-meta" role="status">Looking for improvements…</p>}
    {preview.isError && <div className="org-actions">
      <p className="org-meta" role="alert">{errorMessage(preview.error)}</p>
      <button type="button" className={button} disabled={preview.isFetching} onClick={() => void preview.refetch()}>Try preview again</button>
    </div>}
    {preview.data && !preview.isError && suggestions.length === 0 && <p className="org-meta">No improvement suggested.</p>}
    {scope === "shared" && suggestions.length > 0 && !ownersKnown && <div className="org-actions">
      <p className="org-meta" role="alert">Could not load the names of all affected assistants.</p>
      <button type="button" className={button} disabled={org.isFetching} onClick={() => void org.refetch()}>Refresh assistant names</button>
    </div>}
    {suggestions.filter((suggestion) => !declined.includes(identity(suggestion))).map((suggestion) =>
      <div key={identity(suggestion)} className="org-fieldset grid min-w-0 gap-1 [overflow-wrap:anywhere]">
        <p className="org-meta">{kinds[suggestion.kind]}</p>
        <p className="font-medium">{suggestion.title}</p>
        <p>{suggestion.change}</p>
        <details><summary className="btn-outline btn-row-level cursor-pointer">Why this is suggested</summary><p className="org-meta">{suggestion.reason}</p></details>
        <p className="org-meta">Affects {names(affected)}</p>
        {suggestion.kind === "code" && <p className="org-meta">Checks submissions made through Leadwright.</p>}
        <div className="org-actions">
          {suggestion.token && <button type="button" className={button} disabled={busy || (suggestion.scope === "shared" && !ownersKnown)}
            onClick={() => apply(suggestion)}>{suggestion.scope === "shared" ? "Review shared change" : "Apply to this assistant"}</button>}
          <button type="button" className={button} disabled={busy} onClick={() =>
            setDeclined([...declined, identity(suggestion)])}>Dismiss suggestion</button>
        </div>
      </div>)}
    {preview.data && !preview.isError && (scope === "shared" || (canShare && suggestions.some((s) => s.kind === "code"))) &&
      <div><button type="button" className={button} disabled={busy}
        onClick={() => setScope(scope === "personal" ? "shared" : "personal")}>
        {scope === "personal" ? "Preview shared option" : "Back to personal preview"}
      </button></div>}
    {skill && preview.isError && status.isError && !recovering && <div className="org-actions">
      <p className="org-meta" role="alert">Could not read active improvements.</p>
      <button type="button" className={button} disabled={status.isFetching} onClick={() => void status.refetch()}>Check status again</button>
    </div>}
    {active.length > 0 && <section className="grid gap-2" aria-label="Active improvements">
      <h3 className="font-medium">Active improvements</h3>
      {active.map((item) => <div className="org-actions" key={item.token}>
        <div>
          <p>{item.title} <span className="org-meta">· {names(item.affected)}</span></p>
          {item.drift?.map((change) => <p className="org-meta" key={change}>{driftText[change]}</p>)}
        </div>
        <button type="button" className={button} disabled={busy || status.isFetching}
          onClick={() => setDecision({ request: { action: "undo", scope: item.scope, token: item.token },
            affected: item.affected, title: item.title })}>Undo</button>
      </div>)}
    </section>}
    {update.isPending && <p className="org-meta" role="status">Saving improvement…</p>}
    {receipt && <p className="org-meta" role="status">{receipt}</p>}
    {recovering && <div className="org-actions">
      <p className="org-meta" role="alert">{update.error instanceof ApiError && [409, 412].includes(update.error.status)
        ? errorMessage(update.error) : "The change could not be confirmed. Check current improvements before trying again."}</p>
      {status.isError && <p className="org-meta">Current improvements could not be read. Check the connection and try again.</p>}
      <button type="button" className={button} disabled={status.isFetching || preview.isFetching}
        onClick={() => void recover()}>Check current improvements</button>
    </div>}
    <ConfirmDialog open={held !== null} title={held?.request.action === "undo" ? "Undo this improvement?" : "Apply this shared improvement?"}
      text={held && <>{held.title}. Affects <strong>{names(held.affected)}</strong>.</>}
      testId="skill-improvement-confirm" keepLabel="Cancel"
      confirmLabel={held?.request.action === "undo" ? "Undo improvement" : "Apply shared improvement"}
      onKeep={() => setDecision(null)} onConfirm={() => {
        if (held && !busy) update.mutate(held.request);
        setDecision(null);
      }} />
  </div>;
}
