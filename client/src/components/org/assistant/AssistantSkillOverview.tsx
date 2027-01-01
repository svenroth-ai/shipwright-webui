import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { skillCreatorEntry } from "../../../lib/skillCreatorApi";
import { useMutation, useQuery } from "@tanstack/react-query";

import { assistantKeys, fetchAssistantControl, fetchAssistantSkillOverview, type AssistantSkillOverviewView } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { CapabilityRows } from "../../wizard/AssistantWizard/CreatorOverview";
import "../../wizard/AssistantWizard/creator-chat.css";
import { intentSourceLabel } from "../../wizard/AssistantWizard/IntentPanel";
import { LegacySkillTask } from "./AssistantControlFix";

const button = "btn-outline btn-row-level";

function checkerUnavailable(error: unknown): boolean {
  return error instanceof ApiError && ["skill-check-root-unset", "skill-check-root-unusable"].includes(String(error.payload.reason));
}

function olderBackend(error: unknown): boolean {
  return error instanceof ApiError && ((error.status === 404 && !error.payload.reason) || error.code === "leadwright_usage");
}

function overviewError(error: unknown): string {
  if (checkerUnavailable(error)) return "The Skill Checker is unavailable. Check its installation in Settings.";
  if (error instanceof ApiError && error.code === "assistant_skill_changed") return "The assigned skill changed. Reload the assistant page.";
  if (error instanceof ApiError && error.code === "leadwright_not_configured") return "Leadwright is not configured. Check its installation in Settings.";
  if (olderBackend(error) || error instanceof ApiError && error.code === "leadwright_contract_mismatch") {
    return "This Leadwright installation cannot show the skill overview.";
  }
  return "Could not load the skill overview. Try again.";
}

function SkillDescription({ view }: { view: AssistantSkillOverviewView }) {
  const { intent } = view;
  return <div className="grid gap-2 min-w-0 max-w-[65ch] [overflow-wrap:anywhere]">
    {intent.purpose ? <p className="assistant-skill-purpose">{intent.purpose}</p> : <p className="org-meta">No purpose described yet.</p>}
    <p className="org-meta">{intentSourceLabel(intent)}</p>
    {intent.capabilities.length > 0 && <CapabilityRows title={view.capabilitiesExcerpt ? "Selected capabilities" : "Capabilities"}
      rows={intent.capabilities.map(({ id, text }) => ({ id, title: text }))} />}
    {(intent.scenarios.length > 0 || intent.nonGoals.length > 0) && <details>
      <summary className={button + " cursor-pointer"}>{intent.scenarios.length === 0 ? "Limits" : intent.nonGoals.length === 0 ? "Examples" : "Examples and limits"}</summary>
      {intent.scenarios.length > 0 && <div className="mt-2">
        <h3 className="font-medium">Examples</h3>
        <ul className="list-disc ps-5">{intent.scenarios.map(({ id, text }) => <li key={id}>{text}</li>)}</ul>
      </div>}
      {intent.nonGoals.length > 0 && <div className="mt-2">
        <h3 className="font-medium">Limits</h3>
        <ul className="list-disc ps-5">{intent.nonGoals.map(({ id, text }) => <li key={id}>{text}</li>)}</ul>
      </div>}
    </details>}
  </div>;
}

function BaselineCheck({ id, skill }: { id: string; skill: string }) {
  const hintId = useId();
  const check = useMutation({ mutationFn: () => fetchAssistantControl(id, skill), retry: false });
  const result = check.data;
  return <div className="grid gap-2 justify-items-start">
    <button type="button" className={button} aria-describedby={hintId} disabled={check.isPending} onClick={() => check.mutate()}>Check against baseline</button>
    <p id={hintId} className="org-meta">This checks the approved requirements and can run the skill’s tests.</p>
    {check.isPending && <p role="status" className="org-meta">Checking the approved baseline. Tests may be running…</p>}
    {check.isError && <p role="alert" className="org-meta">{checkerUnavailable(check.error)
      ? "The Skill Checker is unavailable. Check its installation in Settings."
      : check.error instanceof ApiError && check.error.code === "assistant_skill_changed"
        ? "The assigned skill changed. Reload the assistant page."
        : "The baseline check could not finish. Try again."}</p>}
    {result && <p role="status" className="org-meta" data-testid="assistant-control-ok">{result.underControl
      ? result.changedSinceControl ? "The skill did not meet its approved baseline." : "The skill met its approved baseline."
      : "The check found no approved baseline."}</p>}
  </div>;
}

export function AssistantSkillOverview({ id, skill, readOnly = false }: { id: string; skill: string; readOnly?: boolean }) {
  const [reviewId] = useState(assistantChatId);
  const overview = useQuery({
    queryKey: [...assistantKeys.overview(id), skill],
    queryFn: ({ signal }) => fetchAssistantSkillOverview(id, skill, signal),
    retry: false, refetchOnWindowFocus: false,
  });
  const view = overview.isSuccess && !overview.isFetching && overview.data?.skill === skill ? overview.data : undefined;
  const canCheck = view?.baseline === "present" || view?.baseline === "unknown" || olderBackend(overview.error);
  return <div className="org-form assistant-skill-overview assistant-skill-capability-panel" data-testid="assistant-skill-overview" data-has-overview={view !== undefined}>
    {(overview.isPending || overview.isFetching) && <p role="status" className="org-meta">Loading the skill overview…</p>}
    {overview.isError && <div className="org-actions">
      <p role="status" className="org-meta" data-testid="assistant-skill-overview-error">{overviewError(overview.error)}</p>
      <button type="button" className={button} disabled={overview.isFetching} onClick={() => void overview.refetch()}>Refresh overview</button>
    </div>}
    {view && <SkillDescription view={view} />}
    {!readOnly && (view || canCheck) && <div className="grid min-w-0 gap-2 content-start [overflow-wrap:anywhere]">
      {view && (view.baseline === "absent" ? <div className="grid gap-2 justify-items-start" data-testid="assistant-control-hint">
        <p className="org-meta">You can save an approved baseline to detect future changes.</p>
        <LegacySkillTask assistantId={id} skill={skill} control label="Create control task" testId="assistant-control-fix" />
      </div> : <p className="org-meta">{view.baseline === "present"
        ? "An approved baseline is on file." : "Approved baseline status is unavailable."}</p>)}
      {canCheck && <BaselineCheck key={overview.dataUpdatedAt} id={id} skill={skill} />}
      <Link className={button + " justify-self-start"} to={skillCreatorEntry(id,reviewId,"maintenance")}>Review whole skill</Link>
      <p className="org-meta">Discuss overlapping rules and possible improvements before preparing a new version.</p>
    </div>}
  </div>;
}
