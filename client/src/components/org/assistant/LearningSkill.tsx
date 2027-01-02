import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { Link } from "react-router-dom";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { assistantKeys, fetchAssistantPage } from "../../../lib/assistantApi";
import { decisionReferenceLabel } from "../../../lib/decisionDisplay";
import { fetchOrgFileText } from "../../../lib/orgApi";
import { ApiError } from "../../../lib/externalApi";
import { learningKeys, type LearningLineView } from "../../../lib/learningsApi";
import { skillDraft, listCreatorDrafts, creatorDraftLabel, skillCreatorEntry, type SkillCreatorEntryMode, type LearningProblem, type CreatorLearningRef, type SkillDraft } from "../../../lib/skillCreatorApi";
import { FormDialog } from "../../common/FormDialog";
import { SkillEvaluationHistoryButton } from "./SkillEvaluationHistory";
import { CreatorChat } from "../../wizard/AssistantWizard/CreatorChat";
import { isConfirmedPersonalLearning, learningLineWords } from "./AssistantLearnedLine";

function problemMessage(reason: string) {
  switch (reason) {
    case "Learning changed. Refresh the list.": return "This learning changed. Reopen the selection to check its latest wording.";
    case "Personal approval or safe wording could not be verified.": return "Personal approval or safe wording could not be verified.";
    case "Source unavailable or access changed.": return "The original source is unavailable or its access changed.";
    case "Work outcomes cannot be used as observation evidence.": return "This is a work outcome and cannot be used as a personal learning here.";
    default: return "The original source could not be checked. Try again later.";
  }
}

export function LearningSkillButton({ id, lines, disabled, onActivated, skill, bundledObserver = false }: {
  skill?: string; bundledObserver?: boolean; id: string; lines: LearningLineView[]; disabled: boolean; onActivated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [resumeDraft, setResumeDraft] = useState<SkillDraft>();
  const cache = useQueryClient();
  const saved = useQuery({ queryKey: ["skill-creator-resume"], queryFn: () => skillDraft({ action: "read" }), enabled: !disabled, retry: false, gcTime: 0 });
  const eligible = lines.filter(isConfirmedPersonalLearning);
  const catalogue = useQuery({queryKey:["assistant-creator-drafts"],queryFn:listCreatorDrafts,enabled:!disabled,retry:false});
  const [improveId] = useState(assistantChatId);
  const [learningId] = useState(assistantChatId);
  const [maintenanceId] = useState(assistantChatId);
  const resumable = saved.data?.source?.assistantId === id && (saved.data.workspace || saved.data.running || saved.data.messages.length > 0 || saved.data.summary) && (!saved.data.folder || saved.data.plan?.name !== skill) ? saved.data : undefined;
  if (catalogue.data?.sourceDrafts === true) {
    const drafts = catalogue.data.drafts.filter(draft => draft.sourceAssistantId === id && (!draft.savedSkill || draft.savedSkill!==skill));
    if (!drafts.length && !eligible.length && (!skill || bundledObserver)) return null;
    return <div className="org-row flex flex-wrap gap-2">
      {drafts.map(draft=>disabled?<span key={draft.draftId??"legacy"}>{creatorDraftLabel(draft)}</span>:<Link className="btn-outline" key={draft.draftId??"legacy"} to={skillCreatorEntry(id,draft.draftId,draft.maintenance?"maintenance":draft.learningCount===0?"improve":"learnings")}>{creatorDraftLabel(draft)}</Link>)}
      {!disabled && skill && !bundledObserver && <><Link className="btn-outline" to={skillCreatorEntry(id,improveId,"improve")}>Improve current skill</Link><Link className="btn-outline" to={skillCreatorEntry(id,maintenanceId,"maintenance")}>Review whole skill</Link><SkillEvaluationHistoryButton assistantId={id} disabled={disabled}/></>}
      {!disabled && eligible.length>0 && <Link className={bundledObserver?"btn-primary":"btn-outline"} to={skillCreatorEntry(id,learningId,"learnings")}>Create a skill from learnings</Link>}
    </div>;
  }
  if (!resumable && !eligible.length && (!skill || bundledObserver)) return null;
  if (!disabled && catalogue.isPending) return <p role="status" className="org-meta">Checking skill conversations…</p>;
  if (catalogue.isError && !(catalogue.error instanceof ApiError && catalogue.error.code==="creator_drafts_unsupported")) return <div className="org-row"><p role="alert">Could not load saved skill conversations.</p><button className="btn-outline" onClick={()=>void catalogue.refetch()}>Check again</button></div>;

  return <div className="org-row">
    {resumable ? <button type="button" className="btn-primary" disabled={disabled} onClick={() => { setResumeDraft(resumable); setOpen(true); }}>Resume skill conversation</button>
      : <button type="button" className={bundledObserver ? "btn-primary" : "btn-outline btn-row-level"} disabled={disabled} onClick={() => { setResumeDraft(undefined); setOpen(true); }}>{eligible.length ? "Create a skill from learnings" : "Improve current skill"}</button>}
    {open && <LearningSkillDialog id={id} lines={eligible} resumeDraft={resumeDraft} close={() => { setOpen(false); void cache.invalidateQueries({ queryKey: ["skill-creator-resume"] }); }} onActivated={onActivated} />}
  </div>;
}

export function LearningSkillDialog({ id, lines, close, onActivated, resumeDraft, draftId, initialMode, initialRequest }: {
  id: string; lines: LearningLineView[]; close: () => void; onActivated: () => void; resumeDraft?: SkillDraft; draftId?:string; initialRequest?:string; initialMode?:SkillCreatorEntryMode;
}) {
  const cache = useQueryClient();
  const assistant = useQuery({ queryKey: assistantKeys.page(id), queryFn: () => fetchAssistantPage(id), retry: false });
  const log = useQuery({ queryKey: ["org", "shared-doc", "decision_log.md"], queryFn: () => fetchOrgFileText("decision_log.md"), enabled: lines.length > 0, retry: false });
  const decisionLabel = (line: LearningLineView) => decisionReferenceLabel(line.text, log.data) ?? "Source " + line.line;
  const maintenance = initialMode === "maintenance" || !!resumeDraft?.maintenance;
  const [selected, setSelected] = useState<CreatorLearningRef[]>(() => maintenance ? [] : resumeDraft?.source?.learnings ?? lines.map(({ line, hash }) => ({ line, hash })));
  const [issues, setIssues] = useState<LearningProblem[]>([]);
  const [failure, setFailure] = useState<string>();
  const [improve, setImprove] = useState(resumeDraft ? !!resumeDraft.base : initialMode ? (initialMode==="improve" || initialMode==="maintenance") : lines.length === 0);
  const [chat, setChat] = useState(!!resumeDraft || maintenance);
  const [busy, setBusy] = useState(false);
  const selection = selected;
  const selectedLines = lines.filter(line => selection.some(ref => ref.line === line.line && ref.hash === line.hash));
  const improvingCurrent = improve && assistant.data?.bundledObserver !== true;
  const inspect = async () => {
    if (!selection.length && improvingCurrent) { setChat(true); return; }
    setBusy(true);
    setIssues([]);
    setFailure(undefined);
    try {
      const { problems } = await skillDraft({ action: "inspect", source: { assistantId: id, learnings: selection }, ...(draftId?{draftId}:{}) });
      setIssues(problems);
      if (!problems.length) setChat(true);
    } catch (error) {
      setFailure(error instanceof ApiError && error.payload.reason === "creator-evidence-unavailable"
        ? "Some original learning sources could not be checked right now. Your selection is unchanged. Check again when Leadwright and the source are available."
        : error instanceof ApiError && error.status === 412
          ? "A selected learning or its approval changed. Your selection is unchanged. Check the selected learnings and their source access."
          : "Could not verify the selection. Your selection is unchanged. Check source access and try again.");
    }
    finally { setBusy(false); }
  };
  const choose = ({ line, hash }: CreatorLearningRef, checked: boolean) => {
    setSelected(checked ? [...selection.filter(ref => ref.line !== line), { line, hash }] : selection.filter(ref => ref.line !== line));
    setIssues([]);
    setFailure(undefined);
  };
  const activated = () => {
    void cache.invalidateQueries({ queryKey: assistantKeys.page(id) });
    void cache.invalidateQueries({ queryKey: assistantKeys.overview(id) });
    void cache.invalidateQueries({ queryKey: assistantKeys.skill(id) });
    void cache.invalidateQueries({ queryKey: learningKeys.all(id) });
    void cache.invalidateQueries({ queryKey: learningKeys.reminders });
    onActivated();
    close();
  };

  if (maintenance && assistant.isSuccess && (assistant.data.bundledObserver || !assistant.data.skill)) return <div className="org-stack"><p role="alert">This assistant does not have its own skill to review yet. Create a skill from its confirmed learnings first.</p><button className="btn-outline" onClick={close}>Back</button></div>;
  if (chat && assistant.isSuccess && assistant.data.status === "active") return <CreatorChat maintenance={maintenance} draftId={draftId} initialRequest={initialRequest} base={resumeDraft?.base ?? (improvingCurrent ? assistant.data.skill : undefined)} back={() => { if (busy || resumeDraft || maintenance || initialRequest) close(); else setChat(false); }} onBusy={setBusy}
            learning={{ source: { assistantId: id, learnings: selection }, assistantName: assistant.data.name, activeSkill: assistant.data.skill, hasLearningFocus: Boolean(assistant.data.watcherFocus?.trim()), labels: Object.fromEntries(selectedLines.map(line => [line.line, decisionLabel(line)])), evidence: Object.fromEntries(selectedLines.map(line => [line.line, learningLineWords(line.text) ?? ""])), assistantRevision: assistant.data.rev, activated, exclude: ids => { setSelected(selection.filter(r => !ids.includes(r.line))); setChat(false); } }} />;
  return <FormDialog open ground="leadwright" onOpenChange={(next) => { if (!next && !busy) close(); }}
    testId="learning-skill" title={improvingCurrent ? "Improve current skill" : "Create a skill from learnings"} subtitle="Prepare a reusable skill for this assistant."
    sheetClassName="lw-task-form" className="lw-task-form skill-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(38rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl shadow-xl">
    <div className="skill-review min-h-0 content-start overflow-y-auto [overflow-wrap:anywhere]">
      {assistant.isPending && <p role="status">Checking this assistant…</p>}
      {assistant.isError && <p role="alert">Could not check this assistant. <button className="btn-outline btn-row-level" type="button" onClick={() => void assistant.refetch()}>Try again</button></p>}
      {assistant.data?.status === "inactive" && <p>Resume this assistant before using its learning budget.</p>}
      {assistant.isSuccess && assistant.data.status === "active" && <div className="org-form">
          {assistant.data.skill && !assistant.data.bundledObserver && <label className="grid gap-1">Skill
            <MenuSelect aria-label="Skill" className="org-control" disabled={busy} value={improvingCurrent ? "existing" : "new"} onChange={nextValue => setImprove(nextValue === "existing")}>
              <option value="new">Create a new skill</option><option value="existing">Improve {assistant.data.skill}</option>
            </MenuSelect></label>}
          {assistant.data.watcherFocus && <p>Learning focus · {assistant.data.watcherFocus}</p>}
          <h3 className="font-semibold">{selection.length} of {lines.length} personal learnings selected</h3>
          {!lines.length && !improvingCurrent && <p role="status">This assistant has no confirmed personal learnings yet. Confirm learnings on its assistant page first.</p>}
          <p>All confirmed personal learnings start selected. Exclude any that do not apply. Claude also uses the assistant’s learning focus. Its current skill stays in use while you work.</p>
          <div className="flex max-h-64 flex-col gap-1 overflow-y-auto [&>*]:shrink-0" aria-label="Confirmed learnings">
            {lines.map((line) => {
              const checked = selection.some((ref) => ref.line === line.line && ref.hash === line.hash);
              const problem = issues.find(p => p.line === line.line);
              return <label key={line.line + "-" + line.hash} className="flex min-h-11 min-w-0 shrink-0 items-start gap-2 rounded px-2 py-2">
                <input className="h-5 w-5 shrink-0" type="checkbox" checked={checked}
                  disabled={busy} onChange={(event) => choose(line, event.target.checked)} />
                <span className="min-w-0 break-words">{learningLineWords(line.text)}<small className="block" aria-hidden="true">{decisionLabel(line)}</small>
                  {problem && <small className="block">{problemMessage(problem.reason)}</small>}</span>
              </label>;
            })}
          </div>
          {busy && <p role="status">Checking local evidence…</p>}
          {failure && <p role="alert">{failure}</p>}
          {issues.length > 0 && <p role="alert">{issues.length} of {selection.length} selected learnings could not be verified. Your selection is unchanged. Check the marked sources and try again.</p>}
          <div className="org-actions">
            <button className="btn-outline btn-row-level" type="button" onClick={close}>Cancel</button>
            <button className="btn-primary" type="button" disabled={busy || (!improvingCurrent && selection.length === 0) || (lines.length > 0 && log.isPending)} onClick={() => void inspect()}>{issues.length || failure ? "Check again" : "Continue"}</button>
          </div>
        </div>}
    </div>
  </FormDialog>;
}
