import { useState } from "react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { editErrorText, isConflict, refineFocus } from "../../../lib/assistantEditApi";
import { emptyLearningFocus, focusAsText, focusDraft, focusFields, validLearningFocus } from "../../../lib/learningFocus";
import { EditDialogFrame, SaveButtons, useSaveSettings } from "./AssistantEditDialog";
import { beginFocusAdvice, FocusAdvice } from "./FocusAdvice";
import { LearningFocusFields } from "./LearningFocusFields";

/** Transfer only an explicitly selected reply with all four unambiguous headings. */
function suggestionOf(reply: string) {
  const values = {...emptyLearningFocus};
  const headings = [...reply.matchAll(/^\s*(?:#{1,4}\s+)?(?:\*\*)?(Objective|Include|Exclude|Generalization)(?:\*\*)?:?(?:\*\*)?\s*$/gim)];
  if (headings.length !== 4 || headings.some((heading,index)=>heading[1].toLowerCase()!==focusFields[index])) return;
  headings.forEach((heading,index)=>{
    values[focusFields[index]]=reply.slice(heading.index!+heading[0].length,headings[index+1]?.index).trim();
  });
  return validLearningFocus(values)?values:undefined;
}

export function StructuredFocusEditor({view,initial,close,onSimple}:{view:AssistantPageView;initial:string;close:()=>void;onSimple?:()=>void}) {
  const [base] = useState(view);
  const [focus,setFocus] = useState(()=>base.learningFocus??{...emptyLearningFocus,objective:initial});
  const [advice,setAdvice] = useState<string>();
  const [suggestion,setSuggestion] = useState<string>();
  const [question,setQuestion] = useState("");
  const [answer,setAnswer] = useState("");
  const [turns,setTurns] = useState<{question:string;answer:string}[]>([]);
  const [guided,setGuided] = useState(false);
  const [busy,setBusy] = useState(false);
  const [failure,setFailure] = useState(false);
  const [cost,setCost] = useState(0);
  const save = useSaveSettings(base.id);
  const conflict=base.rev!==view.rev || (save.isError&&isConflict(save.error));
  const locked=busy||save.isPending||conflict;
  const valid=validLearningFocus(focus);
  const cleared=focusFields.every(key=>!focus[key].trim());
  const changed=JSON.stringify(focus)!==JSON.stringify(base.learningFocus);
  const cancel=()=>{if(!save.isPending)close();};
  const update=(next:typeof focus)=>{setFocus(next);setQuestion("");setAnswer("");setTurns([]);setFailure(false);};
  const accept=()=>{
    if (locked||!changed||(!valid&&!cleared)) return;
    save.mutate({group:"focus",rev:base.rev,change:cleared?{learningFocus:null,watcherFocus:""}:{learningFocus:focus}}, {onSuccess:close});
  };
  const ask=async()=>{
    setBusy(true);setFailure(false);
    const next=question?[...turns,{question,answer:answer.trim()}]:turns;
    try {
      const result=await refineFocus(base.id,focusAsText(focus),next,base.rev);
      setCost(previous=>previous+result.costUsd);setTurns(next);setQuestion(result.question);setAnswer("");
      const proposed=focusDraft(result.learningFocus);
      if (proposed&&validLearningFocus(proposed)) {setFocus(proposed);setSuggestion(undefined);setQuestion("");setTurns([]);}
      else if (!result.question) {setSuggestion(result.draft);setFailure(true);}
    } catch {setFailure(true);}
    finally {setBusy(false);}
  };
  if(advice&&!conflict)return <EditDialogFrame fit fullSheet title="Refine learning focus" testId="focus-advice-dialog" onClose={cancel}
    footer={<button type="button" className="btn-outline" onClick={()=>setAdvice(undefined)}>Back to focus</button>}>
    <FocusAdvice view={base} conversationId={advice} onGuided={()=>{setGuided(true);setAdvice(undefined);}}
      onUse={reply=>{const proposed=suggestionOf(reply);if(proposed)update(proposed);else setSuggestion(reply);setAdvice(undefined);}}/>
  </EditDialogFrame>;
  return <EditDialogFrame fit fullSheet title="Learning focus" testId="learning-focus-dialog" onClose={cancel}
    footer={<SaveButtons onCancel={cancel} onSave={accept} pending={save.isPending} disabled={locked||!changed||(!valid&&!cleared)} label="Save focus"/>}>
    <p>Refine what {base.name} should learn in its current role, including exceptions and reusable guidance. Review all four fields before saving.</p>
    {suggestion&&<div className="grid gap-2"><strong>Suggestion from Claude</strong><p>Review this wording and transfer the parts you want to the fields below.</p><textarea className="org-control w-full" rows={5} readOnly value={suggestion} aria-label="Suggested focus wording"/><button className="btn-outline btn-row-level self-start" onClick={()=>setSuggestion(undefined)} type="button">Hide suggestion</button></div>}
    <LearningFocusFields value={focus} onChange={update} disabled={locked}/>
    {!valid&&!cleared&&<p role="status" className="aw-muted">Enter a learning objective before saving.</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-outline btn-row-level" disabled={locked} onClick={()=>setAdvice(beginFocusAdvice(base,focusAsText(focus),true))}>Help me refine</button>
      <button type="button" className="btn-outline btn-row-level" disabled={locked} onClick={()=>setGuided(!guided)} aria-expanded={guided}>Guided questions</button>
      {onSimple&&<button type="button" className="btn-outline btn-row-level" disabled={locked} onClick={onSimple}>Use simple focus</button>}
      {!onSimple&&<button type="button" className="btn-outline btn-row-level" disabled={locked} onClick={()=>update({...emptyLearningFocus})}>Clear focus</button>}
    </div>
    {guided&&<div className="grid gap-2"><p className="aw-muted">Claude asks up to three questions using your account. Estimated cap $0.50 per request.</p>
      {question&&<label className="grid gap-2">{question}<textarea className="org-control w-full" rows={3} maxLength={500} disabled={locked} value={answer} onChange={e=>setAnswer(e.target.value.replace(/[\r\n]+/g," "))}/></label>}
      <button type="button" className="btn-outline btn-row-level self-start" disabled={locked||(!!question&&!answer.trim())} onClick={()=>void ask()}>{busy?"Asking Claude…":question?"Send answer":"Ask Claude"}</button>
      {cost>0&&<p className="aw-muted">Claude requests so far: ${cost.toFixed(3)}</p>}
    </div>}
    {failure&&<p role="alert">Could not return a complete focus suggestion. Review or edit the fields yourself, or try again.</p>}
    {conflict?<p role="alert">This assistant changed. Copy your edits and reopen the focus to review the latest version.</p>:save.isError&&<p role="alert">{editErrorText(save.error)}</p>}
  </EditDialogFrame>;
}
