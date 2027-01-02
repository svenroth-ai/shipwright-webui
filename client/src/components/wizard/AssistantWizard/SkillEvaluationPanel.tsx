import { useEffect } from "react";
import { ChevronRight } from "lucide-react";
import { MenuSelect } from "../../common/MenuSelect";
import { DocumentMarkdown } from "../../external/SmartViewer/DocumentMarkdown";
import { learningLineWords, isConfirmedPersonalLearning } from "../../org/assistant/AssistantLearnedLine";
import type { LearningLineView } from "../../../lib/learningsApi";
import { comparisonResultText, type EvaluationCase, type EvaluationReport, type EvaluationSet, type EvaluationVote, type EvaluationJudgement, type EvaluationStatus } from "../../../lib/skillEvaluationApi";
import { evaluationAttempt, type SkillEvaluationController, type useComparisonCaseDraft, type ComparisonVotes } from "./useSkillEvaluation";

const statusText:Record<EvaluationStatus,string>={
  running:"Comparison in progress",
  incomplete:"Comparison could not finish",
  blind:"Your judgement is needed",
  eligible:"Improvement passed the agreed checks",
  blocked:"The revised skill did not pass the agreed checks",
  stale:"The skill, cases or permissions changed",
  declined:"Current skill kept",
  applied:"Comparison accepted",
  replayed:"Repeat evaluation complete",
};
export const evaluationStatusText=(status:EvaluationStatus)=>statusText[status];

export function CaseSetEditor({lines,busy,onFreeze,draft}:{lines:LearningLineView[];busy:boolean;onFreeze:(cases:EvaluationCase[])=>void;draft:ReturnType<typeof useComparisonCaseDraft>}) {
  const {cases,setCases,confirmed,setConfirmed,activeCase,setActiveCase}=draft;
  const sources=lines.filter(isConfirmedPersonalLearning);
  const change=(id:string,patch:Partial<EvaluationCase>)=>{
    setCases(previous=>previous.map(row=>row.id===id?{...row,...patch}:row));
    setConfirmed(false);
  };
  const ready=cases.every(row=>row.input.trim()&&row.expected.trim()&&row.reason.trim())&&
    new Set(cases.map(row=>row.input.trim().replace(/\s+/gu," ").toLowerCase())).size===cases.length&&cases.some(row=>row.challenge&&row.required)&&cases.some(row=>!row.challenge);
  return <section className="creator-section-stack" aria-label="Set comparison cases">
    <h3>Agree on the cases</h3>
    <p>Use two to eight small examples to check whether the new skill improves your results. Keep at least one required example that has never been shown to the proposed skill.</p>
    {cases.map((row,index)=><div key={row.id} className="creator-evaluation-case" data-expanded={activeCase===row.id}>
      <button className="btn-outline creator-evaluation-case-heading" type="button" aria-expanded={activeCase===row.id} aria-label={`Case ${index+1}: ${row.input.trim()||"New example"}`} onClick={()=>setActiveCase(current=>current===row.id?undefined:row.id)}>
        Case {index+1} · {row.challenge?"Unseen example":"Regular example"}<span className="block line-clamp-2 min-w-0 whitespace-normal break-words">{row.input.trim()||"Not yet filled in"}</span>
      </button>
      {activeCase===row.id&&<fieldset>
      <legend className="sr-only">Case {index+1}</legend>
      <label>Input<textarea aria-label="Input" rows={3} maxLength={2000} value={row.input} disabled={busy} onChange={event=>change(row.id,{input:event.target.value})}/></label>
      <label>Check method<MenuSelect aria-label={"Check method for case "+(index+1)} value={row.assessment} disabled={busy} onChange={value=>change(row.id,{assessment:value==="human"?"human":"objective"})}>
        <option value="objective">Exact answer</option><option value="human">Your judgement</option>
      </MenuSelect></label>
      <label>{row.assessment==="objective"?"Expected answer":"Review criteria"}<textarea aria-label={row.assessment==="objective"?"Expected answer":"Review criteria"} rows={2} maxLength={400} value={row.expected} disabled={busy} onChange={event=>change(row.id,{expected:event.target.value})}/></label>
      <label>Why this case matters<textarea aria-label="Why this case matters" rows={2} maxLength={400} value={row.reason} disabled={busy} onChange={event=>change(row.id,{reason:event.target.value})}/></label>
      {!!sources.length&&<label>Optional confirmed learning<MenuSelect aria-label={"Confirmed learning for case "+(index+1)} value={row.learning?String(row.learning.line):""} disabled={busy} onChange={value=>{
        const source=sources.find(line=>String(line.line)===value);
        change(row.id,{learning:source?{line:source.line,hash:source.hash}:undefined});
      }}><option value="">No linked learning</option>{sources.map(line=><option key={line.line} value={String(line.line)}>{learningLineWords(line.text)??"Confirmed learning"}</option>)}</MenuSelect></label>}
      <label className="creator-evaluation-check"><input type="checkbox" checked={row.required} disabled={busy} onChange={event=>change(row.id,{required:event.target.checked})}/> Required</label>
      <label className="creator-evaluation-check"><input type="checkbox" checked={row.challenge} disabled={busy} onChange={event=>change(row.id,{challenge:event.target.checked})}/> Keep this example unseen by the proposed skill</label>
      {cases.length>2&&<button className="btn-outline" type="button" disabled={busy} onClick={()=>{setCases(previous=>previous.filter(item=>item.id!==row.id));setActiveCase(undefined);setConfirmed(false);}}>Remove case {index+1}</button>}
      </fieldset>}
    </div>)}
    <button className="btn-outline" type="button" disabled={busy||cases.length===8} onClick={draft.add}>Add case</button>
    <label className="creator-evaluation-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/> I confirm that these are approved or anonymised examples and may be tested with Claude.</label>
    {!ready&&<p className="org-meta">Fill in distinct examples, including one required unseen example and one regular example.</p>}
    <button type="button" className="btn-primary" disabled={busy||!ready||!confirmed} onClick={()=>onFreeze(cases)}>Freeze case set</button>
  </section>;
}

const caseVerdict={gain:"Improved",loss:"Regressed",tie:"No change",uncertain:"Uncertain"};
function resultLabel(row:EvaluationReport["cases"][number]):string {
  if(row.leftOutcome==="pass"&&row.rightOutcome==="pass")return "Both passed";
  if(row.leftOutcome==="fail"&&row.rightOutcome==="fail")return "Both failed";
  return row.verdict?caseVerdict[row.verdict]:"Review result";
}

function answerLabel(blind:boolean,side:"left"|"right") {
  return blind ? (side==="left"?"Answer A":"Answer B") : (side==="left"?"Current skill":"Proposed skill");
}
function EvalJudgement({report,set,busy,onJudge,votes,onVote}:{report:EvaluationReport;set:EvaluationSet;busy:boolean;onJudge:(judgements:EvaluationJudgement[])=>void;votes:ComparisonVotes;onVote:(id:string,side:"left"|"right",value:EvaluationVote)=>void}) {
  const human=set.cases.filter(item=>item.assessment==="human");
  const checked=human.every(item=>votes[item.id]?.left&&votes[item.id]?.right);
  return <section className="creator-section-stack" aria-label="Review comparison">
    <p>Judge each pair against its frozen criteria. The versions are revealed only after you submit all judgements.</p>
    {human.map(item=>{
      const result=report.cases.find(row=>row.id===item.id);
      if(!result)return null;
      return <fieldset key={item.id} className="creator-evaluation-case">
        <legend>{item.id.replace("case-","Case ")}</legend>
        <p>{item.input}</p><p><strong>Review criteria</strong> {item.expected}</p>
        <p className="org-meta">{item.reason}</p>
        {(["left","right"] as const).map(side=><div key={side} className="creator-evaluation-answer">
          <h4>{answerLabel(true,side)}</h4>
          <DocumentMarkdown isolatedSnapshot text={result[side]}/>
          <MenuSelect aria-label={"Judgement for "+answerLabel(true,side)+" in "+item.id} disabled={busy} value={votes[item.id]?.[side]??""} onChange={value=>{if(value==="pass"||value==="fail"||value==="uncertain")onVote(item.id,side,value);}}>
            <option value="" disabled>Choose judgement</option><option value="pass">Meets criteria</option><option value="fail">Does not meet criteria</option><option value="uncertain">Uncertain</option>
          </MenuSelect>
        </div>)}
      </fieldset>;
    })}
    <button className="btn-primary" type="button" disabled={!checked||busy} onClick={()=>onJudge(human.map(item=>({id:item.id,left:votes[item.id].left!,right:votes[item.id].right!})))}>Submit judgements</button>
  </section>;
}
export function EvaluationReportView({report,set,busy,onJudge,onDecline,votes,onVote,heading}:{report:EvaluationReport;set:EvaluationSet;busy:boolean;onJudge:(judgements:EvaluationJudgement[])=>void;onDecline?:()=>void;heading?:string;votes:ComparisonVotes;onVote:(id:string,side:"left"|"right",value:EvaluationVote)=>void}) {
  const blind=report.status==="blind";
  const resultText=comparisonResultText(report);
  return <section className="creator-section-stack" aria-label="Comparison results">
    <h3>{heading??evaluationStatusText(report.status)}</h3><p>Claude generates answers without tools. Code checks exact answers, and you judge the other results. Automatic script examples are checked separately.</p>
    {!blind&&resultText?<><p className="font-semibold">{resultText}</p><details><summary>How this was checked</summary><p>{report.summary}</p></details></>:<p>{report.summary}</p>}
    {onDecline&&["eligible","blocked","blind"].includes(report.status)&&<button className="btn-outline" type="button" disabled={busy} onClick={onDecline}>Keep current skill</button>}
    {blind?<EvalJudgement key={report.comparisonId+":"+report.reportRevision} report={report} set={set} busy={busy} onJudge={onJudge} votes={votes} onVote={onVote}/>:<div className="creator-evaluation-results">{report.cases.map(row=>{
      const item=set.cases.find(candidate=>candidate.id===row.id);
      if(!item)return null;
      return <details key={row.id} className="creator-evaluation-result">
        <summary><span className="min-w-0"><span className="creator-result-input" title={item.input}>{item.input}</span>
          <span className="org-meta block">{resultLabel(row)}{item.required?" · Required":""}</span></span><ChevronRight size={16} aria-hidden="true"/></summary>
        <p>{item.input}</p><p><strong>{item.assessment==="objective"?"Expected answer":"Review criteria"}</strong> {item.expected}</p>
        <p className="org-meta">{item.reason}</p>
        {(["left","right"] as const).map(side=><div key={side} className="creator-evaluation-answer">
          <h4>{report.kind==="replay"?(side==="left"?"Accepted baseline":"Current skill"):answerLabel(false,side)}</h4>
          {(side==="left"?row.leftOutcome:row.rightOutcome)&&<p className="org-meta">{(side==="left"?row.leftOutcome:row.rightOutcome)==="pass"?"Meets criteria":(side==="left"?row.leftOutcome:row.rightOutcome)==="fail"?"Does not meet criteria":"Uncertain"}</p>}
          <DocumentMarkdown isolatedSnapshot text={row[side]}/>
        </div>)}
      </details>;
    })}</div>}
    {!blind&&report.current&&report.candidate&&<details><summary>Version, timing and model usage</summary>
      <p>Model: {report.model}</p><p>Current version fingerprint: <code>{report.current.digest}</code></p><p>Compared version fingerprint: <code>{report.candidate.digest}</code></p><p>{report.kind==="replay"?"Historical accepted run":"Current version run"}: {(report.current.elapsedMs/1000).toFixed(1)} s · ${report.current.costUsd.toFixed(4)}</p>
      <p>{report.kind==="replay"?"New replay run":"Proposed version run"}: {(report.candidate.elapsedMs/1000).toFixed(1)} s · ${report.candidate.costUsd.toFixed(4)}</p>
    </details>}
  </section>;
}

export function SkillEvaluationPanel({controller,draftId,revision,assistantRevision,prepared,busy,lines}:{
  controller:SkillEvaluationController;draftId:string;revision:number;assistantRevision:number;prepared:boolean;busy:boolean;lines:LearningLineView[];
}) {
  const {adding,setAdding,chosen,setChosen,revoke,setRevoke,caseDraft}=controller;
  const {data,change,visibleReport,read}=controller;
  const available=data?.sets.filter(item=>!item.revoked)??[];
  const selected=chosen===undefined?available.at(-1):available.find(item=>item.setId===chosen);
  useEffect(()=>{if(revoke&&selected?.setId!==revoke)setRevoke(undefined);},[revoke,selected?.setId,setRevoke]);
  const report=visibleReport;
  const reportSet=data?.sets.find(item=>item.setId===report?.setId);
  const working=busy||change.isPending||controller.waiting||report?.status==="running";
  const failure=change.isError||!controller.waiting&&(read.isError||controller.report.isError);
  const attemptScope=selected?draftId+":"+revision+":"+selected.setId:"";
  function freeze(cases:EvaluationCase[]) {
    const existingIds=new Set(data?.sets.map(item=>item.setId));
    const matches=(left:EvaluationCase,right:EvaluationCase)=>
      left.id===right.id&&left.input.trim()===right.input.trim()&&left.expected.trim()===right.expected.trim()&&
      left.reason.trim()===right.reason.trim()&&left.assessment===right.assessment&&left.required===right.required&&
      left.challenge===right.challenge&&left.learning?.line===right.learning?.line&&left.learning?.hash===right.learning?.hash;
    change.mutate({mode:"freeze",permissionConfirmed:true,cases},{onSuccess:state=>{
      const matching=state.sets.filter(set=>!set.revoked&&set.cases.length===cases.length&&set.cases.every((item,index)=>matches(item,cases[index])));
      const added=matching.filter(set=>!existingIds.has(set.setId));
      setChosen(added.length===1?added[0].setId:matching.length===1?matching[0].setId:null);
      setRevoke(undefined);
      setAdding(false);
      caseDraft.reset();
    }});
  }
  function run(){
    if(!selected||!prepared)return;
    const terminal=data?.comparisons.filter(item=>item.status!=="running").map(item=>item.comparisonId)??[];
    const comparisonId=evaluationAttempt(attemptScope,terminal);
    change.mutate({mode:"run",draftId,revision,assistantRevision,setId:selected.setId,comparisonId});
  }
  const caseControls=<div className="creator-section-stack">
    {!adding&&<button className="btn-outline" type="button" disabled={working||failure} onClick={()=>setAdding(true)}>Set comparison cases</button>}
    {adding&&<><CaseSetEditor lines={lines} busy={working} draft={caseDraft} onFreeze={freeze}/>
      <button className="btn-outline" type="button" disabled={working} onClick={()=>{setAdding(false);caseDraft.reset();}}>Cancel new case set</button></>}
    {available.length>0&&<label>Frozen case set<MenuSelect aria-label="Frozen case set" value={selected?.setId??""} disabled={working} onChange={id=>{setChosen(id);setRevoke(undefined);}}>
        <option value="" disabled>Choose case set</option>
        {available.map((item,index)=><option key={item.setId} value={item.setId}>Case set {index+1} · {item.cases.length} cases</option>)}
      </MenuSelect></label>}
    {selected&&<>
      <details><summary>Review the agreed cases ({selected.cases.length})</summary><ol>{selected.cases.map(item=><li key={item.id}><strong>{item.input}</strong><p>{item.expected}</p><p>{item.reason}{item.challenge?" · Unseen example":""}{item.required?" · Required":""}</p></li>)}</ol></details>
      {!prepared&&<p>Prepare the revised skill before comparing it with the current one.</p>}
      <p>Claude compares the two versions using the assistant’s rolling budget. No tools are executed.</p>
      <button className="btn-primary" type="button" disabled={!prepared||working||failure} onClick={run}>{change.isPending&&change.variables?.mode==="run"?"Comparing…":"Compare both versions"}</button>
      {revoke===selected.setId?<div><p>Revoke this case set? Its past reports stay in history but the set may no longer be used.</p><button className="btn-outline" type="button" disabled={working} onClick={()=>{change.mutate({mode:"revoke",setId:selected.setId});setRevoke(undefined);}}>Revoke set</button> <button className="btn-outline" type="button" onClick={()=>setRevoke(undefined)}>Cancel</button></div>:<button className="btn-outline" type="button" disabled={working} onClick={()=>setRevoke(selected.setId)}>Revoke case set</button>}
    </>}
  </div>;
  return <section className="creator-section-stack" aria-label="Skill comparison">
    {!adding&&!selected&&<p>Optional. Compare both skill versions on the same examples before choosing whether to use the change.</p>}
    {controller.waiting?<p role="status">A comparison is already running. You can leave and return. Checking the saved result…</p>:read.isPending?<p role="status">Checking saved case sets…</p>:null}
    {failure&&<div role="alert"><p>{change.isError?"The last comparison action could not be confirmed. Your existing skill and saved cases are kept. Check the saved state before trying again.":"Could not read the saved comparison."}</p>
      <button type="button" className="btn-outline" onClick={()=>{void read.refetch();if(controller.reportId)void controller.report.refetch();change.reset();}}>Check again</button></div>}
    {data&&data.comparisons.length>1? <label>Saved comparison<MenuSelect aria-label="Saved comparison" value={controller.reportId??report?.comparisonId??""} onChange={controller.setReportId}>
      <option value="" disabled>Choose a comparison</option>{data.comparisons.map(item=><option key={item.comparisonId} value={item.comparisonId}>{evaluationStatusText(item.status)} · {new Date(item.createdAt).toLocaleString()}</option>)}
    </MenuSelect></label>:null}
    {controller.linked&&controller.latest&&!controller.showingCurrent&&<button type="button" className="btn-outline" onClick={()=>controller.setReportId(undefined)}>Return to latest comparison</button>}
    {change.isPending&&change.variables?.mode==="run"&&<p role="status">Testing both versions on the same cases. You can leave and come back to the saved result.</p>}
    {report&&reportSet&&<EvaluationReportView report={report} set={reportSet} busy={working||failure} onJudge={judgements=>change.mutate({mode:"judge",comparisonId:report.comparisonId,reportRevision:report.reportRevision,judgements})}
      votes={controller.votesFor(report)} onVote={(id,side,value)=>controller.vote(report,id,side,value)} onDecline={()=>change.mutate({mode:"decline",comparisonId:report.comparisonId,reportRevision:report.reportRevision})}/>}
    {report&&!adding?<details className="creator-evaluation-controls"><summary>Cases and comparison settings</summary>{caseControls}</details>:caseControls}
  </section>;
}
