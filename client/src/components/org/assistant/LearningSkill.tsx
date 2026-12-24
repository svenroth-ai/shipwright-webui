import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { assistantKeys, fetchAssistantPage } from "../../../lib/assistantApi";
import type { LearningLineView } from "../../../lib/learningsApi";
import { skillDraft, type LearningProblem, type CreatorLearningRef } from "../../../lib/skillCreatorApi";
import { FormDialog } from "../../common/FormDialog";
import { CreatorChat } from "../../wizard/AssistantWizard/CreatorChat";
import { isConfirmedPersonalLearning, learningLineWords } from "./AssistantLearnedLine";

export function LearningSkillButton({ id, lines, disabled, onActivated }: {
  id: string; lines: LearningLineView[]; disabled: boolean; onActivated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const eligible = lines.filter(isConfirmedPersonalLearning);
  if (eligible.length === 0) return null;
  return <div className="org-row">
    <button type="button" className="btn-outline btn-row-level" disabled={disabled} onClick={() => setOpen(true)}>Create a skill from learnings</button>
    {open && <LearningSkillDialog id={id} lines={eligible} close={() => setOpen(false)} onActivated={onActivated} />}
  </div>;
}

function LearningSkillDialog({ id, lines, close, onActivated }: {
  id: string; lines: LearningLineView[]; close: () => void; onActivated: () => void;
}) {
  const cache = useQueryClient();
  const assistant = useQuery({ queryKey: assistantKeys.page(id), queryFn: () => fetchAssistantPage(id), retry: false });
  const [selected, setSelected] = useState<CreatorLearningRef[]>(() => lines.map(({ line, hash }) => ({ line, hash })));
  const [issues, setIssues] = useState<LearningProblem[]>([]);
  const [failure, setFailure] = useState(false);
  const [chat, setChat] = useState(false);
  const [busy, setBusy] = useState(false);
  const selection = selected;
  const inspect = async () => {
    setBusy(true);
    setFailure(false);
    try {
      const { problems } = await skillDraft({ action: "inspect", source: { assistantId: id, learnings: selection } });
      setIssues(problems);
      if (!problems.length) setChat(true);
    } catch { setFailure(true); }
    finally { setBusy(false); }
  };
  const choose = ({ line, hash }: CreatorLearningRef, checked: boolean) =>
    setSelected(checked ? [...selection, { line, hash }] : selection.filter((ref) => ref.line !== line));
  const activated = () => {
    void cache.invalidateQueries({ queryKey: assistantKeys.page(id) });
    void cache.invalidateQueries({ queryKey: assistantKeys.overview(id) });
    void cache.invalidateQueries({ queryKey: assistantKeys.skill(id) });
    onActivated();
    close();
  };

  return <FormDialog open ground="leadwright" onOpenChange={(next) => { if (!next && !busy) close(); }}
    testId="learning-skill" title="Create a skill from learnings" subtitle="Prepare a reusable skill for this assistant."
    sheetClassName="lw-task-form" className="lw-task-form skill-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(38rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl shadow-xl">
    <div className="skill-review min-h-0 content-start overflow-y-auto [overflow-wrap:anywhere]">
      {assistant.isPending && <p role="status">Checking this assistant…</p>}
      {assistant.isError && <p role="alert">Could not check this assistant. <button className="btn-outline btn-row-level" type="button" onClick={() => void assistant.refetch()}>Try again</button></p>}
      {assistant.data?.status === "inactive" && <p>Resume this assistant before using its learning budget.</p>}
      {assistant.isSuccess && assistant.data.status === "active" && (chat
        ? <CreatorChat back={() => setChat(false)} onBusy={setBusy}
            learning={{ source: { assistantId: id, learnings: selection }, assistantName: assistant.data.name, assistantRevision: assistant.data.rev, activated, exclude: ids => { setSelected(selection.filter(r => !ids.includes(r.line))); setChat(false); } }} />
        : <div className="org-form">
          <h3 className="font-semibold">{selection.length} of {lines.length} personal learnings selected</h3>
          <p>All confirmed personal learnings start selected. Exclude any that do not apply. Claude also uses the assistant’s learning focus. Its current skill stays in use while you work.</p>
          <div className="grid max-h-64 gap-1 overflow-y-auto" aria-label="Confirmed learnings">
            {lines.map((line) => {
              const checked = selection.some((ref) => ref.line === line.line && ref.hash === line.hash);
              return <label key={line.line + "-" + line.hash} className="flex min-h-11 items-start gap-2 rounded px-2 py-2">
                <input className="h-5 w-5 shrink-0" type="checkbox" checked={checked}
                  disabled={busy} onChange={(event) => choose(line, event.target.checked)} />
                <span>{learningLineWords(line.text)}<small className="block" aria-hidden="true">Line {line.line}</small>
                  {issues.find(p => p.line === line.line)?.reason}</span>
              </label>;
            })}
          </div>
          {busy && <p role="status">Checking local evidence…</p>}
          {failure && <p role="alert">Could not verify the complete selection. Check the assistant and Leadwright version, then retry.</p>}
          {issues.length > 0 && <div role="alert">{issues.length} unresolved. Check the marked sources or
            <button type="button" className="btn-outline" disabled={busy} onClick={() => {
              setSelected(selection.filter(r => !issues.some(p => p.line === r.line))); setIssues([]);
            }}>Exclude unresolved learnings</button></div>}
          <div className="org-actions">
            <button className="btn-outline btn-row-level" type="button" onClick={close}>Cancel</button>
            <button className="btn-primary" type="button" disabled={busy || selection.length === 0} onClick={() => void inspect()}>Continue</button>
          </div>
        </div>)}
    </div>
  </FormDialog>;
}
