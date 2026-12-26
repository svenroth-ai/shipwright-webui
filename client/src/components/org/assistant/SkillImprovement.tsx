import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantKeys } from "../../../lib/assistantApi";
import { learningKeys } from "../../../lib/learningsApi";
import { ApiError } from "../../../lib/externalApi";
import {
  assessLearning, improvementKey, skillImprovement, type ImprovementScope, type ImprovementSuggestion,
  type ImprovementTarget, type ImprovementWrite,
} from "../../../lib/skillImprovementApi";
import { AssessmentNote, ImprovementDetails } from "./SkillImprovementDetails";
import { ConfirmDialog } from "../../common/ConfirmDialog";

const button = "btn-outline btn-row-level";
const kinds = {
  code: "Output check", configuration: "Configuration", guidance: "Personal guidance", intent: "Clarify the job",
  approval: "Approval step", review: "Needs separate review",
};
const driftText = {
  "skill-edited": "The skill text changed.",
  "skill-replaced": "This assistant now uses a different skill.",
  "owners-changed": "The shared check still covers only the assistants originally approved.",
};
const skillTarget = { source: "skill" } as const;

function errorMessage(err: unknown, learning = false) {
  if (err instanceof ApiError) {
    if (learning && err.code === "busy") return "Another assessment is running. You can review this learning manually or try again.";
    if (err.status === 409 || err.status === 412) return "The skill, learning or affected assistants changed. Read a fresh preview.";
    if (err.status === 404 || err.status === 503) return "Skill improvements are unavailable. Check the Leadwright installation in Settings.";
  }
  return "Could not load skill improvements. Try again.";
}

export function SkillImprovements({ id, initiallyOpen, changes, consolidate }: { id: string; initiallyOpen: boolean; changes?: ReactNode; consolidate?: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <div className="org-form justify-items-start">
    <div className="org-actions">
      {changes}
      <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide suggestions" : "Suggestions"}
      </button>
      {consolidate}
    </div>
    {open && <ImprovementPanel id={id} target={skillTarget} />}
  </div>;
}

export function LearningImprovement({ id, line, hash, expectedSkill }: { id: string; line: number; hash: string; expectedSkill: string }) {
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
    {seen && <ImprovementPanel id={id} target={{ source: "learning", line, hash }} expectedSkill={expectedSkill} />}
  </div>;
}

function ImprovementPanel({ id, target, expectedSkill }: { id: string; target: ImprovementTarget; expectedSkill?: string }) {
  const qc = useQueryClient();
  const org = useOrgChart();
  const [scope, setScope] = useState<ImprovementScope>("personal");
  const [declined, setDeclined] = useState<string[]>([]);
  const [decision, setDecision] = useState<{ request: ImprovementWrite; affected: string[]; title: string; reviewed?: ImprovementSuggestion } | null>(null);
  const [receipt, setReceipt] = useState("");
  const skill = target.source === "skill";
  const key = improvementKey(id);
  const preview = useQuery({
    queryKey: [...key, skill ? "preview" : "assess", target, scope, expectedSkill],
    queryFn: async (context) => {
      if (target.source === "skill") return skillImprovement(id, { action: "preview", ...target, scope }, context.signal);
      const view = await assessLearning(id, { action: "assess", ...target, scope }, context);
      if (expectedSkill !== undefined && view.skill !== expectedSkill) throw new ApiError("assistant_skill_changed", 409, {});
      return view;
    },
    retry: false, retryOnMount: skill, staleTime: skill ? 60_000 : Infinity, gcTime: skill ? 300_000 : 1_800_000,
    refetchOnWindowFocus: false, refetchOnReconnect: skill, networkMode: skill ? "online" : "always",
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
      if (!skill) setDeclined((old) => [...old, ...suggestions.filter((item) => item.token === request.token).map(identity)]);
      setReceipt(request.action === "undo" ? "Improvement undone." : "Improvement applied.");
      await Promise.all([
        qc.invalidateQueries({
          queryKey: key.slice(0, -1),
          predicate: (query) => query.queryKey[3] !== "assess",
        }),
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
  const assessment = preview.data?.assessment;
  const suggestions = preview.isError || assessment?.state === "pending" ? [] : preview.data?.suggestions ?? [];
  const currentPreview = preview.isSuccess ? preview.data : undefined;
  const currentStatus = status.isSuccess ? status.data : undefined;
  const currentView = currentStatus && (!currentPreview || status.dataUpdatedAt > preview.dataUpdatedAt)
    ? currentStatus : currentPreview;
  const active = skill ? currentView?.active ?? [] : [];
  const identity = (s: ImprovementSuggestion) => JSON.stringify([s.scope, s.kind, s.line, s.hash, s.title, s.token]);
  const apply = (suggestion: ImprovementSuggestion) => {
    if (!suggestion.token || busy || ((suggestion.scope === "shared" || suggestion.program) && !ownersKnown)) return;
    const request = { action: "apply", source: suggestion.source, line: suggestion.line, hash: suggestion.hash,
      scope: suggestion.scope, token: suggestion.token } as const;
    if (request.scope === "shared" || suggestion.program) setDecision({
      request, affected, title: suggestion.title, ...(suggestion.program ? { reviewed: suggestion } : {}),
    });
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
  return <div className="lw-form-surface grid w-full min-w-0 gap-2 rounded-lg p-3" data-testid={skill ? "skill-improvements" : "learning-improvement"}>
    {skill && <p className="org-meta">See what would change and who it would affect.</p>}
    {preview.isPending && <p className="org-meta" role="status">{skill ? "Looking for improvements…" : "Waiting for Claude’s assessment…"}</p>}
    {!skill && !preview.isError && preview.data && <AssessmentNote assessment={assessment} hasSuggestions={suggestions.length > 0} />}
    {preview.isError && <div className="org-actions">
      <p className="org-meta" role="alert">{errorMessage(preview.error, !skill)}</p>
      <button type="button" className={button} disabled={preview.isFetching} onClick={() => void preview.refetch()}>{skill ? "Try preview again" : "Retry assessment"}</button>
    </div>}
    {!skill && assessment?.state === "pending" && <div><button type="button" className={button}
      disabled={preview.isFetching} onClick={() => void preview.refetch()}>Check assessment again</button></div>}
    {preview.data && !preview.isError && suggestions.length === 0 && assessment?.state !== "pending" && <p className="org-meta">No improvement suggested.</p>}
    {(scope === "shared" || suggestions.some((item) => item.program && item.token)) && suggestions.length > 0 && !ownersKnown && <div className="org-actions">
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
        {suggestion.kind === "code" && suggestion.token && <p className="org-meta">Checks submissions made through Leadwright.</p>}
        <ImprovementDetails suggestion={suggestion} />
        <div className="org-actions">
          {suggestion.token && <button type="button" className={suggestion.program ? "btn-primary btn-row-level" : button} disabled={busy || ((suggestion.scope === "shared" || suggestion.program !== undefined) && !ownersKnown)}
            onClick={() => apply(suggestion)}>{suggestion.program ? "Review output check" : suggestion.scope === "shared" ? "Review shared change" : "Apply to this assistant"}</button>}
          <button type="button" className={button} disabled={busy} onClick={() =>
            setDeclined([...declined, identity(suggestion)])}>Dismiss suggestion</button>
        </div>
      </div>)}
    {(scope === "shared" || (canShare && suggestions.some((s) => s.token))) &&
      <div><button type="button" className={button} disabled={scope === "shared" ? update.isPending || recovering : busy}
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
    <ConfirmDialog leadwright open={held !== null} title={held?.request.action === "undo" ? "Undo this improvement?" : held?.reviewed ? "Apply this output check?" : "Apply this shared improvement?"}
      text={held && <>{held.title}. Affects <strong>{names(held.affected)}</strong>.
        {held.reviewed && <> {held.reviewed.change} This applies the check to Leadwright submissions.</>}</>}
      testId="skill-improvement-confirm" keepLabel="Cancel"
      confirmLabel={held?.request.action === "undo" ? "Undo improvement" : held?.reviewed ? "Apply output check" : "Apply shared improvement"}
      onKeep={() => setDecision(null)} onConfirm={() => {
        if (held && !busy && (!held.reviewed || ownersKnown)) update.mutate(held.request);
        setDecision(null);
      }} />
  </div>;
}
