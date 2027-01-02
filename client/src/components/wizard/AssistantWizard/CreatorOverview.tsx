import type { ReactNode } from "react";
import { BookOpen, ChevronRight, CircleCheck, Circle, LoaderCircle, FileText, Globe, Layers, ListChecks, Paperclip, type LucideIcon } from "lucide-react";
import type { SkillDraft } from "../../../lib/skillCreatorApi";
import { compareCapabilities } from "./capabilityComparison";

function OverviewItems({ values }: { values: string[] }) {
  return <ul>{values.map((value, i) => <li key={i}>{value}</li>)}</ul>;
}

/** Native disclosure preserves keyboard access and keeps every section in one scroll region. */
export function OverviewRow({ icon: Icon, title, detail, children }: {
  icon: LucideIcon; title: string; detail?: string; children: ReactNode;
}) {
  return <details className="creator-overview-row">
    <summary><Icon size={17} aria-hidden="true" /><span className="creator-row-title">{title}</span>
      {detail && <span className="creator-row-detail">{detail}</span>}
      <ChevronRight className="creator-row-chevron" size={16} aria-hidden="true" />
    </summary>
    <div className="creator-row-body">{children}</div>
  </details>;
}

export function OverviewGroup({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return <section className="creator-overview-group">
    <h3>{title}{count !== undefined && <span className="creator-section-count"> {count}</span>}</h3>
    <div className="creator-row-group">{children}</div>
  </section>;
}

/** The same capability rows in the creator and in an installed skill's overview. */
export function CapabilityRows({ rows, title = "Capabilities" }: {
  rows: { id: string; title: string; detail?: string; children?: ReactNode }[];
  title?: string;
}) {
  return <OverviewGroup title={title} count={rows.length}>
    {rows.map(row => row.children === undefined
      ? <div className="creator-overview-row creator-capability-static" key={row.id}>
          <Layers size={17} aria-hidden="true" /><span className="creator-row-title">{row.title}</span>
        </div>
      : <OverviewRow key={row.id} icon={Layers} title={row.title} detail={row.detail}>{row.children}</OverviewRow>)}
  </OverviewGroup>;
}

export function OverviewPhase({ phase, ready }: { phase: string; ready: boolean }) {
  return <span className="creator-phase" role="status">{ready && <CircleCheck size={15} aria-hidden="true" />}{phase}</span>;
}

const prepareSteps = [
  ["validating", "Check draft"], ["testing", "Test automatic checks"],
  ["auditing", "Review instructions"], ["verifying", "Final verification"],
] as const;

/** Phase states reflect the reported native transition; completion comes only from the verified result. */
export function CreatorPrepareStatus({phase,title,description}:{phase?:typeof prepareSteps[number][0]|"reused";title:string;description:string}) {
  const current=prepareSteps.findIndex(([key])=>key===phase);
  return <section className="creator-prepare-status" aria-label="Skill preparation" data-testid="creator-prepare-status">
    <div className="creator-prepare-heading" role="status" aria-live="polite"><LoaderCircle className="creator-prepare-spinner" size={24} aria-hidden="true"/><div><h3>{title}</h3><p>{description}</p></div></div>
    {phase!=="reused"&&<ol className="creator-prepare-steps">{prepareSteps.map(([key,label],index)=>{
      const completed=current>=0&&index<current;
      const active=index===current;
      return <li key={key} data-state={completed?"completed":active?"active":"pending"} aria-current={active?"step":undefined}>
        {completed?<CircleCheck size={18} aria-hidden="true"/>:active?<LoaderCircle size={18} className="creator-prepare-spinner" aria-hidden="true"/>:<Circle size={18} aria-hidden="true"/>}<span>{label}</span><small>{completed?"Done":active?"In progress":"Pending"}</small>
      </li>;
    })}</ol>}
    <p className="creator-prepare-help">You can leave and return while preparation continues.</p>
  </section>;
}

function CapabilityChanges({ before, capabilities }: { before: string; capabilities: string[] }) {
  const changes = compareCapabilities(before, capabilities);
  return <section aria-label="Capability changes">
    {!changes ? <p>The original has no unambiguous capability list. Compare the earlier and proposed instructions below.</p> : <>
      {changes.newOrRephrased.length ? <><strong>New or rephrased ({changes.newOrRephrased.length})</strong><OverviewItems values={changes.newOrRephrased} /></> : <p>No new capability wording.</p>}
      {!!changes.previousWording.length && <details><summary>Previous wording no longer present ({changes.previousWording.length})</summary><OverviewItems values={changes.previousWording} /></details>}
      {!!changes.unchanged.length && <details><summary>Exact wording unchanged ({changes.unchanged.length})</summary><OverviewItems values={changes.unchanged} /></details>}
    </>}
  </section>;
}

function mappedLines(draft: SkillDraft, capability?: number): number[] {
  const selected = new Set(draft.source?.learnings.map(row => row.line) ?? []);
  const plan = draft.plan;
  const explicit = draft.coverage?.some(row => row.incorporated !== undefined);
  return [...new Set(draft.coverage?.filter(row => (!explicit || row.incorporated === true) && !row.unresolved && row.capability > 0 && row.capability <= (plan?.capabilities.length ?? 0) &&
    (capability === undefined || row.capability === capability) && !!row.treatment && plan?.instructions.includes(row.treatment))
    .flatMap(row => row.lines).filter(line => selected.has(line)) ?? [])];
}

export function SkillCapabilities({ draft, sources }: {
  draft: SkillDraft; sources: (lines: number[]) => ReactNode;
}) {
  const { plan, coverage } = draft;
  if (!plan) return null;
  return <section className="creator-section-stack" aria-label="Skill preview">
    <section className="creator-purpose"><h3>Purpose</h3><p>{plan.intent}</p></section>
    <CapabilityRows rows={plan.capabilities.map((capability, i) => {
      const rows = coverage?.filter(row => row.capability === i + 1) ?? [];
      const lines = mappedLines(draft, i + 1);
      const detail = lines.length ? lines.length + (lines.length === 1 ? " learning" : " learnings") : undefined;
      return {
        id: String(i), title: capability, detail,
        children: rows.length ? <>{rows.map((row, j) => <div key={j}><p>{row.unresolved && <strong>Unresolved: </strong>}{row.incorporated === false && <strong>Not incorporated: </strong>}{row.treatment}</p>{(row.unresolved || row.incorporated === false) && sources(row.lines)}</div>)}
          {!!lines.length && <><strong>From {detail}</strong>{sources(lines)}</>}</> : <p>No individual learning mapping in this draft.</p>,
      };
    })} />
  </section>;
}

export function SkillReview({ draft }: { draft: SkillDraft }) {
  const { plan, audit, before, preview, dependencies, reference, referenceText } = draft;
  if (!plan && !before && !preview && !dependencies?.length && !reference) return null;
  return <OverviewGroup title="Review">
    {audit && <OverviewRow icon={CircleCheck} title="Prompt review" detail={draft.maintenance && draft.outcome === "failed" ? "Action needed" : "Complete"}>
      <p>Claude’s review findings. You can ask for revisions in the chat.</p><pre>{audit}</pre>
    </OverviewRow>}
    {plan && <OverviewRow icon={FileText} title="Skill instructions"><pre>{plan.instructions}</pre></OverviewRow>}
    {!!plan?.processOutline?.length && <OverviewRow icon={ListChecks} title="Suggested work process"><p>Guidance for future work. Actual progress appears in Work &amp; reviews.</p><OverviewItems values={plan.processOutline} /></OverviewRow>}
    {plan && <OverviewRow icon={ListChecks} title="Examples and limits">
      <OverviewItems values={plan.scenarios} />
      {!!plan.boundaries.length && <><strong>Out of scope</strong><OverviewItems values={plan.boundaries} /></>}
    </OverviewRow>}
    {before && plan && <OverviewRow icon={Layers} title="Capability changes"><CapabilityChanges before={before} capabilities={plan.capabilities} /></OverviewRow>}
    {before && <OverviewRow icon={FileText} title="Before · current instructions"><pre>{before}</pre></OverviewRow>}
    {preview && <OverviewRow icon={FileText} title="After · proposed instructions"><pre>{preview}</pre></OverviewRow>}
    {(draft.steps ?? plan?.steps ?? (plan?.step ? [plan.step] : [])).map(step => <OverviewRow key={step.name} icon={ListChecks} title={"Automated step: " + step.name} detail={step.transform.tests.length + " examples"}>
      {step.transform.tests.map((test, i) => <div key={i}><strong>Example {i + 1}</strong><pre>{test.input}{"\n"}Expected: {test.expected}</pre></div>)}
      <details><summary>View code</summary><pre>{JSON.stringify(step.config, null, 2)}{"\n"}{step.transform.code}</pre></details>
    </OverviewRow>)}
    {!!dependencies?.length && <OverviewRow icon={FileText} title="Preserved files"><OverviewItems values={dependencies} /></OverviewRow>}
    {reference && <OverviewRow icon={Paperclip} title={"Reference · " + reference}><pre>{referenceText}</pre></OverviewRow>}
  </OverviewGroup>;
}

export function SkillSources({ draft, count, children }: { draft: SkillDraft; count: number; children: ReactNode }) {
  const mapped = mappedLines(draft).length;
  const explicitCoverage = draft.coverage?.some(row => row.incorporated !== undefined);
  const detail = explicitCoverage && !!draft.audit ? mapped + " of " + count + " incorporated" :
    draft.ready && !!draft.audit && mapped === count ? mapped + " of " + count + " used" :
    mapped ? mapped + " of " + count + " mapped" : count + " selected";
  if (!count && !draft.research) return null;
  return <OverviewGroup title="Learnings and research">
    {count > 0 && <OverviewRow icon={BookOpen} title="Learnings" detail={detail}>{children}</OverviewRow>}
    {draft.research && <OverviewRow icon={Globe} title="Public sources" detail={draft.research.sources.length + (draft.research.sources.length === 1 ? " source" : " sources")}>
      <ol>{draft.research.sources.map((source, i) => <li key={i}><a href={source.url} rel="noreferrer" target="_blank">{source.title}</a><p>{source.finding}</p></li>)}</ol>
    </OverviewRow>}
  </OverviewGroup>;
}
