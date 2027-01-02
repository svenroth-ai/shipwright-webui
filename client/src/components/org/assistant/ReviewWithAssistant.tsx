import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { assistantChatId, assistantChatKey, listAssistantChats } from "../../../lib/assistantChatApi";
import { saveDraft } from "../../../lib/assistantChatDraft";
import { sha256Hex } from "../../../lib/orgBlockDigest";
import type { AssistantPageView } from "../../../lib/assistantApi";
import type { ProposedDecisionEntry } from "../../../lib/orgDecisionsApi";
import { fetchPendingLearnings } from "../../../lib/pendingLearningsApi";
import { parseReviewSummary, reviewEditedLine, reviewItems, reviewPrompt, reviewReplyDisplay, REVIEW_PROMPT_LIMIT, type Recommendation, type ReviewItem } from "../../../lib/learningReview";
import { EditDialogFrame } from "./AssistantEditDialog";
import { AssistantAdviceChat } from "./AssistantAdviceChat";
import { ReviewSummary } from "./ReviewSummary";
import { useDecisionActions, type DecisionReceipt } from "../useDecisionActions";

import { durableReviewSession, type SavedLearningReview } from "../../../lib/learningReviewApi";
import type { LearningReviewController } from "../../../hooks/useLearningReview";
import { readLocalReview, writeLocalReview, clearLocalReview, readDeviceReview, writeDeviceReview, clearDeviceReview, matchingReviewItems, exactReviewItems, type ReviewSession, type ReviewDraft } from "../../../lib/learningReviewSession";
export { savedLearningTopics } from "../../../lib/learningReviewSession";
export function hasSavedLearningReview(id:string){return !!readLocalReview(id);}

export function ReviewWithAssistant({view,entries,close,selectAllInitially=false,persistence}:{view:AssistantPageView;entries:ProposedDecisionEntry[];close:()=>void;selectAllInitially?:boolean;persistence?:LearningReviewController}){
  const contextList=useQuery({queryKey:[...assistantChatKey,"review-contexts"],queryFn:()=>listAssistantChats(),retry:false,enabled:entries.some(entry=>entry.block.includes("Learning (context "))});
  const contexts=contextList.data?.contexts??[];
  const current=reviewItems(entries,view.id,contexts);
  const durable=!!persistence?.data&&!persistence.unsupported;
  const [baseRevision,setBaseRevision]=useState(persistence?.data?.revision);
  const [session,setSession]=useState<ReviewSession|undefined>(()=>{
    if(!persistence)return readLocalReview(view.id);
    const saved=persistence.session;
    if(!saved)return;
    return durable&&persistence.data?.session?readDeviceReview(view.id,persistence.data.revision,saved)??saved:saved;
  });
  const [selected,setSelected]=useState<string[]>(()=>selectAllInitially&&reviewPrompt(current).length<=REVIEW_PROMPT_LIMIT?current.map(item=>item.fingerprint):[]);
  const [snapshot,setSnapshot]=useState<ReviewItem[]|undefined>(()=>session?.review?matchingReviewItems(current,session.references):session?exactReviewItems(current,session.references):undefined);
  const [review,setReview]=useState<ReviewDraft|undefined>(()=>session?.review);
  const authoritative=persistence?.data?.session;
  const sameRevision=durable&&baseRevision===persistence?.data?.revision;
  const remaining=session?matchingReviewItems(current,session.references).filter(item=>{
    if(!sameRevision||persistence?.canImport)return true;
    if(authoritative?.conversationId===session.conversationId)return authoritative.references.some(ref=>ref.id===item.id&&ref.fingerprint===item.fingerprint);
    return !persistence?.data?.stale;
  }):[];
  const recommendations=review?.open?review.recommendations.filter(row=>remaining.some(item=>item.id===row.id)):undefined;
  const chosen=review?.chosen??[];
  const setChosen=(ids:string[])=>setReview(current=>current?{...current,chosen:ids}:current);
  const setRecommendations=(rows:Recommendation[])=>setReview(current=>current?{...current,recommendations:current.recommendations.map(row=>rows.find(item=>item.id===row.id)??row)}:current);
  useEffect(()=>{
    if(!session)return;
    if(durable&&baseRevision!==undefined&&!persistence?.canImport)writeDeviceReview(view.id,baseRevision,{...session,review});
    else writeLocalReview(view.id,{...session,review});
  },[session,review,view.id,durable,baseRevision,persistence?.canImport]);
  const [receipts,setReceipts]=useState<Record<string,DecisionReceipt>>({});
  const [problem,setProblem]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const [confirming,setConfirming]=useState(false);
  const live=useRef(true);
  const inFlight=useRef(false);
  const savingRef=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const actions=useDecisionActions(async()=>undefined);
  const candidates=current.filter(item=>selected.includes(item.fingerprint));
  const promptFits=reviewPrompt(candidates).length<=REVIEW_PROMPT_LIMIT;
  const remoteChanged=durable&&persistence?.data?.revision!==baseRevision;
  const availableIds=new Set(remaining.map(item=>item.id));
  const projected=session&&remaining.length?{...session,references:session.references.filter(ref=>availableIds.has(ref.id)),review:review?{...review,recommendations:review.recommendations.filter(row=>availableIds.has(row.id)),chosen:review.chosen.filter(id=>availableIds.has(id))}:undefined}:null;
  const saveValid=projected?.review?.recommendations.every(row=>row.reason.trim()&&(row.action!=="edit"||reviewEditedLine(remaining.find(item=>item.id===row.id)!,row.wording??"")))??true;
  const dirty=durable&&!!projected&&JSON.stringify(durableReviewSession(projected))!==JSON.stringify(durableReviewSession(persistence?.data?.session??null));
  function adopt(saved:SavedLearningReview,chosenIds:string[]=[]) {
    const next=saved.session??undefined;
    const nextReview=next?.review?{...next.review,chosen:chosenIds.filter(id=>next.references.some(ref=>ref.id===id)&&next.review!.recommendations.some(row=>row.id===id&&row.action!=="defer"))}:undefined;
    setBaseRevision(saved.revision);setSession(next);setReview(nextReview);
    setSnapshot(next?.review?matchingReviewItems(current,next.references):next?exactReviewItems(current,next.references):undefined);
    setReceipts({});setConfirming(false);clearDeviceReview(view.id);
  }
  async function persist(next:ReviewSession|null,chosenIds:string[]=[]) {
    if(!durable||!persistence||baseRevision===undefined||savingRef.current||remoteChanged||persistence.error)return false;
    savingRef.current=true;setSaving(true);setProblem(undefined);
    try{
      const importing=!!next&&persistence.canImport&&next.conversationId===persistence.legacy?.conversationId;
      const saved=await persistence.save(baseRevision,next,importing);
      if(live.current)adopt(saved,chosenIds);
      return true;
    }catch{if(live.current)setProblem("Could not save this review for all devices. Your current draft is kept here. Check the saved review before trying again.");return false;}
    finally{savingRef.current=false;if(live.current)setSaving(false);}
  }
  async function reloadSaved(replace=false) {
    if(!persistence||savingRef.current)return;
    setSaving(true);setProblem(undefined);
    try{const saved=await persistence.readLatest();if(replace||!session)adopt(saved);}catch{setProblem("Saved review could not be loaded. Your current draft is kept here.");}
    finally{setSaving(false);}
  }
  function start(){
    if(!candidates.length||!promptFits||savingRef.current)return;
    const items=candidates.map((item,index)=>({...item,id:`L${index+1}`}));
    const conversationId=assistantChatId();
    const next={conversationId,references:items.map(({id,fingerprint})=>({id,fingerprint}))};
    saveDraft(conversationId,reviewPrompt(items));
    if(durable){void persist(next);return;}
    writeLocalReview(view.id,next);
    setSession(next);setSnapshot(items);setReview(undefined);setReceipts({});setProblem(undefined);
  }
  function reset(){
    if(durable){void persist(null);return;}
    clearLocalReview(view.id);
    setSession(undefined);setSnapshot(undefined);setReview(undefined);setReceipts({});setProblem(undefined);setConfirming(false);
  }
  function takeSuggestion(reply:string){
    if(!snapshot||!session||savingRef.current)return;
    const replyDigest=sha256Hex(new TextEncoder().encode(reply)).slice(0,32);
    if(review?.replyDigest===replyDigest){setReview({...review,open:true});setProblem(undefined);return;}
    if(snapshot.length!==session.references.length){setProblem("Some proposals changed or were already decided. Open the saved review of the remaining proposals instead.");return;}
    const next=parseReviewSummary(reply,snapshot);
    if(!next){setProblem("The assistant’s reply does not contain a complete review of the selected proposals. Ask for the review summary again.");return;}
    const summary:ReviewDraft={replyDigest,recommendations:next,chosen:[],open:true};
    setReview(summary);setProblem(undefined);setConfirming(false);
    if(durable)void persist({...session,review:summary});
  }
  const saveStatus=durable?<div className="grid gap-2 org-meta" role="status">
    {persistence?.error?<><p>Saved review is unavailable. Your draft is kept here.</p><button type="button" className="btn-outline" onClick={()=>void reloadSaved()}>Try again</button></>:remoteChanged?<><p>This review changed on another device. Reload the saved review before applying any decisions.</p><button type="button" className="btn-outline" disabled={saving} onClick={()=>void reloadSaved(true)}>Reload saved review</button></>:saving?<p>Saving review…</p>:dirty?<><p>Changes are on this device. Save them to continue on another device.</p>{!saveValid&&<p>Complete the edited wording and dismissal reasons before saving.</p>}<button type="button" className="btn-outline" disabled={!saveValid} onClick={()=>{if(projected)void persist(projected,review?.chosen);}}>Save review for all devices</button>{problem&&<button type="button" className="btn-outline" onClick={()=>void reloadSaved()}>Check saved review</button>}</>:session?<><p>Review saved for all devices. Selections are local until you confirm.</p>{problem&&<button type="button" className="btn-outline" onClick={()=>void reloadSaved()}>Check saved review</button>}</>:null}
  </div>:persistence?.unsupported?<p className="org-meta">This review is saved only on this device.</p>:null;
  const omitted=Math.max((session?.references.length??0)-remaining.length,persistence?.data?.omitted??0);
  const pending=(recommendations??[]).filter(item=>chosen.includes(item.id)&&!receipts[item.id]&&item.action!=="defer");
  const valid=!saving&&!remoteChanged&&!persistence?.error&&!dirty&&!!snapshot&&pending.length>0&&pending.every(row=>{
    const item=snapshot.find(candidate=>candidate.id===row.id);
    return !!item&&(row.action==="edit"?!!reviewEditedLine(item,row.wording??""):row.action!=="dismiss"||!!row.reason.trim());
  });
  async function apply(){
    if(!snapshot||!valid||inFlight.current)return;
    inFlight.current=true;setBusy(true);setConfirming(false);setProblem(undefined);
    try{
      if(durable&&persistence){
        const latest=await persistence.readLatest();
        if(latest.revision!==baseRevision||!latest.session||latest.session.conversationId!==session?.conversationId||!pending.every(row=>latest.session!.references.some(ref=>ref.id===row.id&&snapshot.some(item=>item.id===ref.id&&item.fingerprint===ref.fingerprint)))){setProblem("The saved review changed. Reload it before confirming decisions.");return;}
      }
      const initial=await fetchPendingLearnings();
      const exact=reviewItems(initial.entries,view.id,contexts);
      const selectedItems=pending.map(row=>snapshot.find(item=>item.id===row.id)!);
      if(!exactReviewItems(exact,selectedItems)){setProblem("A selected proposal changed or is no longer pending. Nothing was applied. Reopen the current review.");return;}
      for(const recommendation of pending){
        if(!live.current)break;
        const original=snapshot.find(item=>item.id===recommendation.id)!;
        const refreshed=await fetchPendingLearnings();
        const item=exactReviewItems(reviewItems(refreshed.entries,view.id,contexts),[original])?.[0];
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
    finally{inFlight.current=false;setBusy(false);if(durable&&persistence)void persistence.readLatest().catch(()=>undefined);}
  }
  if(session&&(!snapshot||!snapshot.length))return <EditDialogFrame fit title="Review with assistant" testId="learning-review-advice" onClose={close} footer={<button type="button" className="btn-outline" disabled={saving||remoteChanged} onClick={reset}>Start a fresh review</button>}>
    {saveStatus}{problem&&<p role="alert">{problem}</p>}<p>The earlier review includes proposals that changed or were decided. Open its conversation or start a fresh review of the remaining proposals.</p><Link to={`/chat/${encodeURIComponent(session.conversationId)}`} className="btn-outline">Open conversation</Link>
  </EditDialogFrame>;
  if(session&&recommendations&&snapshot)return <EditDialogFrame fit fullSheet title="Learning review summary" testId="learning-review-summary" onClose={()=>{if(!busy)close();}} footer={<>
    <button type="button" className="btn-outline" disabled={busy} onClick={()=>{setReview(current=>current?{...current,open:false}:current);setConfirming(false);}}>Back to conversation</button>
    <button type="button" className="btn-primary" disabled={!valid||busy} onClick={()=>setConfirming(true)}>{busy?"Applying decisions…":`Confirm selected (${pending.length})`}</button>
  </>}>
    {saveStatus}{omitted>0&&<p role="status">{omitted} {omitted===1?"proposal changed or was already decided":"proposals changed or were already decided"}. {remaining.length===0?"No proposals remain in this review.":remaining.length===1?"The other proposal is ready to review.":`The other ${remaining.length} are ready to review.`}</p>}
    <ReviewSummary items={remaining.map(item=>({...item,destination:current.find(candidate=>candidate.fingerprint===item.fingerprint)?.destination??item.destination}))} recommendations={recommendations} selected={chosen} receipts={receipts} busy={busy} onSelect={setChosen} onChange={setRecommendations}/>
    {problem&&<p role="alert">{problem}</p>}
    {confirming&&<div role="group" aria-label="Confirm selected learning decisions" className="grid gap-2 border-t pt-3"><strong>Apply {pending.length} selected decisions?</strong><p>Each decision is checked and recorded separately. If one cannot be confirmed, the remaining items wait for your review.</p><div className="flex gap-2"><button type="button" className="btn-outline" onClick={()=>setConfirming(false)}>Cancel</button><button type="button" className="btn-primary" onClick={()=>void apply()}>Apply selected decisions</button></div></div>}
  </EditDialogFrame>;
  if(session&&snapshot)return <EditDialogFrame fit fullSheet title="Review with assistant" testId="learning-review-advice" onClose={close} footer={<button type="button" className="btn-outline" onClick={close}>Leave review</button>}>
    {saveStatus}{problem&&<p role="alert">{problem}</p>}
    {snapshot.length!==session.references.length&&review&&<button type="button" className="btn-primary" onClick={()=>setReview({...review,open:true})}>Open saved review of remaining proposals</button>}
    <AssistantAdviceChat view={view} conversationId={session.conversationId} onUse={takeSuggestion} suggestionLabel="Open review summary" primarySuggestion canUseSuggestion={text=>/```json\s*\n/i.test(text)} presentAssistantText={(text,done)=>reviewReplyDisplay(text,done,snapshot)} emptyHint="Send the prepared request to discuss the selected learning proposals." initialDraft={durable&&!persistence?.data?.conversationStarted&&!review&&snapshot.length===session.references.length?reviewPrompt(snapshot):undefined} help={`${snapshot.length} selected ${snapshot.length===1?"proposal":"proposals"}. Review related topics and choose which recommendations to apply.`}/>
  </EditDialogFrame>;
  return <EditDialogFrame fit fullSheet title="Review with assistant" testId="learning-review-selection" onClose={close} footer={<button type="button" className="btn-primary" disabled={saving||remoteChanged||persistence?.error||!candidates.length||!promptFits||view.status!=="active"} onClick={start}>Continue ({candidates.length})</button>}>
    {saveStatus}{problem&&<p role="alert">{problem}</p>}<p>Choose the learning proposals to discuss with {view.name}. The conversation cannot confirm them for you.</p>
    {!current.length&&<p>No eligible learning proposals are waiting.</p>}
    {current.length>1&&<button type="button" className="btn-outline self-start" onClick={()=>setSelected(selected.length===current.length?[]:current.map(item=>item.fingerprint))}>{selected.length===current.length?"Clear selection":"Select all"}</button>}
    <details open={!selectAllInitially||!selected.length}><summary>Adjust selected proposals ({selected.length})</summary><div className="grid gap-1">{current.map(item=><label key={item.fingerprint} className="flex gap-3 items-start py-2 min-h-11"><input type="checkbox" className="size-5 shrink-0" checked={selected.includes(item.fingerprint)} onChange={event=>setSelected(previous=>event.target.checked?[...previous,item.fingerprint]:previous.filter(id=>id!==item.fingerprint))}/><span>{item.rule}</span></label>)}</div></details>
    {!promptFits&&<p role="alert">This selection is too large for one conversation message. Choose fewer proposals and review the remainder separately.</p>}
  </EditDialogFrame>;
}
