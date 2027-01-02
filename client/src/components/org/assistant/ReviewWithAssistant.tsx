import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { assistantChatId, assistantChatKey, listAssistantChats } from "../../../lib/assistantChatApi";
import { saveDraft } from "../../../lib/assistantChatDraft";
import { sha256Hex } from "../../../lib/orgBlockDigest";
import type { AssistantPageView } from "../../../lib/assistantApi";
import type { ProposedDecisionEntry } from "../../../lib/orgDecisionsApi";
import { fetchPendingLearnings } from "../../../lib/pendingLearningsApi";
import { parseReviewSummary, reviewEditedLine, reviewItems, reviewPrompt, reviewTopic, reviewTopicGroups, reviewReplyDisplay, REVIEW_PROMPT_LIMIT, type Recommendation, type ReviewItem } from "../../../lib/learningReview";
import { EditDialogFrame } from "./AssistantEditDialog";
import { AssistantAdviceChat } from "./AssistantAdviceChat";
import { ReviewSummary } from "./ReviewSummary";
import { useDecisionActions, type DecisionReceipt } from "../useDecisionActions";

type Reference=Pick<ReviewItem,"id"|"fingerprint">;
type ReviewDraft = {replyDigest:string; recommendations:Recommendation[]; chosen:string[]; open:boolean};
type Session={conversationId:string;references:Reference[];review?:ReviewDraft};
function savedReviewDraft(value:unknown,references:Reference[]):ReviewDraft|undefined {
  if(!value||typeof value!=="object")return;
  const draft=value as Partial<ReviewDraft>;
  if(typeof draft.replyDigest!=="string"||!/^[a-f0-9]{32}$/.test(draft.replyDigest)||typeof draft.open!=="boolean"||!Array.isArray(draft.recommendations)||draft.recommendations.length!==references.length||!Array.isArray(draft.chosen))return;
  const ids=new Set(references.map(ref=>ref.id));
  for(const row of draft.recommendations){
    if(!row||typeof row!=="object"||!ids.delete(row.id)||!["accept","edit","dismiss","defer"].includes(row.action)||typeof row.reason!=="string"||row.reason.length>320||row.action==="edit"&&(typeof row.wording!=="string"||row.wording.length>600)||row.action!=="edit"&&row.wording!==undefined)return;
  }
  if(new Set(draft.chosen).size!==draft.chosen.length||!draft.chosen.every(id=>draft.recommendations!.some(row=>row.id===id&&row.action!=="defer")))return;
  return {replyDigest:draft.replyDigest,recommendations:draft.recommendations.map(row=>{const {topic,...rest}=row;const checked=reviewTopic(topic);return checked?{...rest,topic:checked}:rest;}),chosen:draft.chosen,open:draft.open};
}
const storageKey=(id:string)=>`assistant-learning-review:${id}`;
function storedReview(id:string):Session|undefined{
  try{
    const raw=JSON.parse(sessionStorage.getItem(storageKey(id))??"null");
    if(!raw||typeof raw.conversationId!=="string"||!/^[a-f0-9-]{36}$/.test(raw.conversationId)||!Array.isArray(raw.references)||!raw.references.length||raw.references.length>100||!raw.references.every((ref:Reference)=>ref&&/^L\d+$/.test(ref.id)&&/^[a-f0-9]{32}$/.test(ref.fingerprint)))return;
    return {conversationId:raw.conversationId,references:raw.references,review:savedReviewDraft(raw.review,raw.references)};
  }catch{return;}
}
export function hasSavedLearningReview(id:string){return !!storedReview(id);}
export function savedLearningTopics(id:string,entries:ProposedDecisionEntry[]) {
  const session=storedReview(id);
  const items=session&&resolve(reviewItems(entries,id),session.references);
  const groups=session?.review&&items?reviewTopicGroups(session.review.recommendations):[];
  if(!items||!groups.some(group=>group.title))return undefined;
  const topics:Record<string,{title?:string;action:Recommendation["action"]}>={};
  for(const group of groups)for(const row of group.rows){
    const item=items.find(candidate=>candidate.id===row.id);
    if(item)topics[item.fingerprint]={title:group.residual?undefined:group.title,action:row.action};
  }
  return topics;
}
function resolve(current:ReviewItem[],references:Reference[]):ReviewItem[]|undefined{
  if(new Set(references.map(ref=>ref.id)).size!==references.length||new Set(references.map(ref=>ref.fingerprint)).size!==references.length)return;
  const items:ReviewItem[]=[];
  for(const ref of references){
    const matches=current.filter(item=>item.fingerprint===ref.fingerprint);
    if(matches.length!==1)return;
    items.push({...matches[0],id:ref.id});
  }
  return items;
}

export function ReviewWithAssistant({view,entries,close,selectAllInitially=false}:{view:AssistantPageView;entries:ProposedDecisionEntry[];close:()=>void;selectAllInitially?:boolean}){
  const contextList=useQuery({queryKey:[...assistantChatKey,"review-contexts"],queryFn:()=>listAssistantChats(),retry:false,enabled:entries.some(entry=>entry.block.includes("Learning (context "))});
  const contexts=contextList.data?.contexts??[];
  const current=reviewItems(entries,view.id,contexts);
  const [session,setSession]=useState<Session|undefined>(()=>storedReview(view.id));
  const [selected,setSelected]=useState<string[]>(()=>selectAllInitially&&reviewPrompt(current).length<=REVIEW_PROMPT_LIMIT?current.map(item=>item.fingerprint):[]);
  const [snapshot,setSnapshot]=useState<ReviewItem[]|undefined>(()=>session?resolve(current,session.references):undefined);
  const [review,setReview]=useState<ReviewDraft|undefined>(()=>session?.review);
  const recommendations=review?.open?review.recommendations:undefined;
  const chosen=review?.chosen??[];
  const setChosen=(ids:string[])=>setReview(current=>current?{...current,chosen:ids}:current);
  const setRecommendations=(rows:Recommendation[])=>setReview(current=>current?{...current,recommendations:rows}:current);
  useEffect(()=>{
    if(!session)return;
    try{sessionStorage.setItem(storageKey(view.id),JSON.stringify({...session,review}));}catch{/* Current review remains usable. */}
  },[session,review,view.id]);
  const [receipts,setReceipts]=useState<Record<string,DecisionReceipt>>({});
  const [problem,setProblem]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [confirming,setConfirming]=useState(false);
  const live=useRef(true);
  const inFlight=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const actions=useDecisionActions(async()=>undefined);
  const candidates=current.filter(item=>selected.includes(item.fingerprint));
  const promptFits=reviewPrompt(candidates).length<=REVIEW_PROMPT_LIMIT;
  function start(){
    if(!candidates.length||!promptFits)return;
    const items=candidates.map((item,index)=>({...item,id:`L${index+1}`}));
    const conversationId=assistantChatId();
    const next={conversationId,references:items.map(({id,fingerprint})=>({id,fingerprint}))};
    saveDraft(conversationId,reviewPrompt(items));
    try{sessionStorage.setItem(storageKey(view.id),JSON.stringify(next));}catch{/* Current review remains usable. */}
    setSession(next);setSnapshot(items);setReview(undefined);setReceipts({});setProblem(undefined);
  }
  function reset(){
    try{sessionStorage.removeItem(storageKey(view.id));}catch{/* Keep current state. */}
    setSession(undefined);setSnapshot(undefined);setReview(undefined);setReceipts({});setProblem(undefined);setConfirming(false);
  }
  function takeSuggestion(reply:string){
    if(!snapshot)return;
    const next=parseReviewSummary(reply,snapshot);
    if(!next){setProblem("The assistant’s reply does not contain a complete review of the selected proposals. Ask for the review summary again.");return;}
    const replyDigest=sha256Hex(new TextEncoder().encode(reply)).slice(0,32);
    setReview(current=>current?.replyDigest===replyDigest?{...current,open:true}:{replyDigest,recommendations:next,chosen:[],open:true});
    setProblem(undefined);setConfirming(false);
  }
  const pending=(recommendations??[]).filter(item=>chosen.includes(item.id)&&!receipts[item.id]&&item.action!=="defer");
  const valid=!!snapshot&&pending.length>0&&pending.every(row=>{
    const item=snapshot.find(candidate=>candidate.id===row.id);
    return !!item&&(row.action==="edit"?!!reviewEditedLine(item,row.wording??""):row.action!=="dismiss"||!!row.reason.trim());
  });
  async function apply(){
    if(!snapshot||!valid||inFlight.current)return;
    inFlight.current=true;setBusy(true);setConfirming(false);setProblem(undefined);
    try{
      const initial=await fetchPendingLearnings();
      const exact=reviewItems(initial.entries,view.id,contexts);
      const selectedItems=pending.map(row=>snapshot.find(item=>item.id===row.id)!);
      if(!resolve(exact,selectedItems)){setProblem("A selected proposal changed or is no longer pending. Nothing was applied. Reopen the current review.");return;}
      for(const recommendation of pending){
        if(!live.current)break;
        const original=snapshot.find(item=>item.id===recommendation.id)!;
        const refreshed=await fetchPendingLearnings();
        const item=resolve(reviewItems(refreshed.entries,view.id,contexts),[original])?.[0];
        if(!item){setProblem("A proposal changed or was decided elsewhere. Remaining recommendations are waiting for your review.");break;}
        if(!live.current)break;
        const line=recommendation.action==="edit"?reviewEditedLine(item,recommendation.wording??""):item.line;
        if(!line){setProblem("The edited wording is no longer valid. Review it before proceeding.");break;}
        const receipt=recommendation.action==="dismiss"?await actions.handleReject(item.id,item.entry,recommendation.reason):await actions.handleCountersign(item.id,item.entry,line);
        if(receipt&&(receipt.status.kind==="done"||receipt.status.kind==="rejected")){
          setReceipts(previous=>({...previous,[item.id]:receipt}));
          if(receipt.status.kind==="done"&&receipt.status.loggedLineDiffers || receipt.status.kind==="rejected"&&receipt.status.alreadyRejected){setProblem("An earlier decision was found. Check its actual wording before continuing with the remaining items.");break;}
        }else{setProblem("A decision could not be confirmed. Check the Inbox and decision history before continuing. Remaining items were not submitted.");break;}
      }
    }catch{setProblem("Could not confirm the current proposals. Check the Inbox before trying again.");}
    finally{inFlight.current=false;setBusy(false);}
  }
  if(session&&!snapshot)return <EditDialogFrame fit title="Review with assistant" testId="learning-review-advice" onClose={close} footer={<button type="button" className="btn-outline" onClick={reset}>Start a fresh review</button>}>
    <p>The earlier review includes proposals that changed or were decided. Open its conversation or start a fresh review of the remaining proposals.</p><Link to={`/chat/${encodeURIComponent(session.conversationId)}`} className="btn-outline">Open conversation</Link>
  </EditDialogFrame>;
  if(session&&recommendations&&snapshot)return <EditDialogFrame fit fullSheet title="Learning review summary" testId="learning-review-summary" onClose={()=>{if(!busy)close();}} footer={<>
    <button type="button" className="btn-outline" disabled={busy} onClick={()=>{setReview(current=>current?{...current,open:false}:current);setConfirming(false);}}>Back to conversation</button>
    <button type="button" className="btn-primary" disabled={!valid||busy} onClick={()=>setConfirming(true)}>{busy?"Applying decisions…":`Confirm selected (${pending.length})`}</button>
  </>}>
    <ReviewSummary items={snapshot.map(item=>({...item,destination:current.find(candidate=>candidate.fingerprint===item.fingerprint)?.destination??item.destination}))} recommendations={recommendations} selected={chosen} receipts={receipts} busy={busy} onSelect={setChosen} onChange={setRecommendations}/>
    {problem&&<p role="alert">{problem}</p>}
    {confirming&&<div role="group" aria-label="Confirm selected learning decisions" className="grid gap-2 border-t pt-3"><strong>Apply {pending.length} selected decisions?</strong><p>Each decision is checked and recorded separately. If one cannot be confirmed, the remaining items wait for your review.</p><div className="flex gap-2"><button type="button" className="btn-outline" onClick={()=>setConfirming(false)}>Cancel</button><button type="button" className="btn-primary" onClick={()=>void apply()}>Apply selected decisions</button></div></div>}
  </EditDialogFrame>;
  if(session&&snapshot)return <EditDialogFrame fit fullSheet title="Review with assistant" testId="learning-review-advice" onClose={close} footer={<button type="button" className="btn-outline" onClick={close}>Leave review</button>}>
    {problem&&<p role="alert">{problem}</p>}
    <AssistantAdviceChat view={view} conversationId={session.conversationId} onUse={takeSuggestion} suggestionLabel="Open review summary" primarySuggestion canUseSuggestion={text=>/```json\s*\n/i.test(text)} presentAssistantText={(text,done)=>reviewReplyDisplay(text,done,snapshot)} emptyHint="Send the prepared request to discuss the selected learning proposals." help={`${snapshot.length} selected ${snapshot.length===1?"proposal":"proposals"}. Review related topics and choose which recommendations to apply.`}/>
  </EditDialogFrame>;
  return <EditDialogFrame fit fullSheet title="Review with assistant" testId="learning-review-selection" onClose={close} footer={<button type="button" className="btn-primary" disabled={!candidates.length||!promptFits||view.status!=="active"} onClick={start}>Continue ({candidates.length})</button>}>
    <p>Choose the learning proposals to discuss with {view.name}. The conversation cannot confirm them for you.</p>
    {!current.length&&<p>No eligible learning proposals are waiting.</p>}
    {current.length>1&&<button type="button" className="btn-outline self-start" onClick={()=>setSelected(selected.length===current.length?[]:current.map(item=>item.fingerprint))}>{selected.length===current.length?"Clear selection":"Select all"}</button>}
    <details open={!selectAllInitially||!selected.length}><summary>Adjust selected proposals ({selected.length})</summary><div className="grid gap-1">{current.map(item=><label key={item.fingerprint} className="flex gap-3 items-start py-2 min-h-11"><input type="checkbox" className="size-5 shrink-0" checked={selected.includes(item.fingerprint)} onChange={event=>setSelected(previous=>event.target.checked?[...previous,item.fingerprint]:previous.filter(id=>id!==item.fingerprint))}/><span>{item.rule}</span></label>)}</div></details>
    {!promptFits&&<p role="alert">This selection is too large for one conversation message. Choose fewer proposals and review the remainder separately.</p>}
  </EditDialogFrame>;
}
