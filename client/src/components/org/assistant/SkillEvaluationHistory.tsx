import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { assistantKeys,fetchAssistantPage } from "../../../lib/assistantApi";
import { MenuSelect } from "../../common/MenuSelect";
import { FormDialog } from "../../common/FormDialog";
import { EvaluationReportView, evaluationStatusText } from "../../wizard/AssistantWizard/SkillEvaluationPanel";
import { evaluationAttempt,useSkillEvaluation } from "../../wizard/AssistantWizard/useSkillEvaluation";

function EvaluationHistory({assistantId,close}:{assistantId:string;close:()=>void}) {
  const assistant=useQuery({queryKey:assistantKeys.page(assistantId),queryFn:()=>fetchAssistantPage(assistantId),retry:false});
  const controller=useSkillEvaluation(assistantId);
  const {data,change,read,visibleReport:report}=controller;
  const [correction,setCorrection]=useState("");
  const [baseline,setBaseline]=useState("");
  const set=data?.sets.find(item=>item.setId===report?.setId);
  const accepted=data?.comparisons.filter(item=>item.status==="applied"&&item.kind==="comparison"&&!data.sets.find(set=>set.setId===item.setId)?.revoked)??[];
  const selected=accepted.find(item=>item.comparisonId===baseline);
  const busy=change.isPending||controller.waiting||report?.status==="running";
  function replay(){
    if(!selected||!assistant.data)return;
    const scope=assistantId+":replay:"+assistant.data.rev+":"+selected.comparisonId;
    const complete=data?.comparisons.filter(item=>item.status!=="running").map(item=>item.comparisonId)??[];
    change.mutate({mode:"replay",comparisonId:selected.comparisonId,assistantRevision:assistant.data.rev,requestId:evaluationAttempt(scope,complete)});
  }
  return <FormDialog open ground="leadwright" title="Skill comparison history" subtitle="Review accepted versions and record later corrections." testId="skill-evaluation-history" onOpenChange={open=>{if(!open)close();}}
      sheetClassName="lw-task-form" className="lw-task-form skill-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(44rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl shadow-xl">
    <div className="skill-review min-h-0 overflow-y-auto grid gap-4 p-4">
      {controller.unsupported?<p>Update Leadwright to compare skills and retain their evaluation history.</p>:<>
        {controller.waiting?<p role="status">An evaluation is running. Checking the saved result…</p>:read.isPending&&<p role="status">Loading comparison history…</p>}
        {(!controller.waiting&&(read.isError||controller.report.isError)||change.isError||assistant.isError)&&<div role="alert"><p>The last request could not be confirmed. Check the saved history before trying again.</p><button className="btn-outline" type="button" onClick={()=>{void read.refetch();void assistant.refetch();if(controller.reportId)void controller.report.refetch();change.reset();}}>Check again</button></div>}
        {data&&<>
          {!data.comparisons.length&&<p>There are no comparisons for this assistant yet. Start one during a skill improvement.</p>}
          {!!data.comparisons.length&&<label>Saved comparison<MenuSelect aria-label="Saved comparison" value={controller.reportId??report?.comparisonId??""} onChange={controller.setReportId}>
            <option value="" disabled>Choose a comparison</option>{data.comparisons.map(item=><option key={item.comparisonId} value={item.comparisonId}>{evaluationStatusText(item.status)} · {new Date(item.createdAt).toLocaleString()}</option>)}
          </MenuSelect></label>}
          {report&&set&&<EvaluationReportView heading="Results" report={report} set={set} busy={busy||change.isError} votes={controller.votesFor(report)} onVote={(id,side,value)=>controller.vote(report,id,side,value)} onJudge={judgements=>change.mutate({mode:"judge",comparisonId:report.comparisonId,reportRevision:report.reportRevision,judgements})}/>}
          {!!accepted.length&&<section className="grid gap-2"><h3>Repeat the accepted comparison</h3><p>Run the active skill once against the original accepted answers, using the same frozen cases and the assistant’s rolling budget. This does not change the active skill.</p>
            <MenuSelect aria-label="Accepted comparison" value={baseline} onChange={setBaseline} disabled={busy}><option value="">Choose an accepted comparison</option>{accepted.map(item=><option key={item.comparisonId} value={item.comparisonId}>{new Date(item.createdAt).toLocaleString()}</option>)}</MenuSelect>
            <button className="btn-outline" type="button" disabled={!selected||busy||!assistant.isSuccess||change.isError} onClick={replay}>Repeat comparison</button>
            {change.isPending&&change.variables?.mode==="replay"&&<p role="status">Repeating the agreed checks…</p>}
          </section>}
          <section className="grid gap-2"><h3>Record a correction</h3><p>Describe a later error or limitation. The note is tied to the currently active skill version.</p>
            <label className="grid gap-1">Correction<textarea className="org-control" rows={3} maxLength={600} value={correction} onChange={event=>setCorrection(event.target.value)} disabled={busy}/></label>
            <button className="btn-outline" type="button" disabled={!correction.trim()||busy||!assistant.isSuccess||change.isError} onClick={()=>{if(assistant.data)change.mutate({mode:"correction",assistantRevision:assistant.data.rev,text:correction},{onSuccess:()=>setCorrection("")});}}>Record for this version</button>
            {data.corrections.length>0&&<ul className="grid gap-3">{data.corrections.map((note,index)=><li key={note.digest+":"+index}><p>{note.text}</p><p className="org-meta">{note.skill} · {new Date(note.createdAt).toLocaleString()}</p></li>)}</ul>}
          </section>
        </>}
      </>}
    </div>
  </FormDialog>;
}

export function SkillEvaluationHistoryButton({assistantId,disabled}:{assistantId:string;disabled:boolean}) {
  const [open,setOpen]=useState(false);
  return <><button className="btn-outline" type="button" disabled={disabled} onClick={()=>setOpen(true)}>Comparison history</button>{open&&<EvaluationHistory assistantId={assistantId} close={()=>setOpen(false)}/>}</>;
}
