import { scheduleDescription,type ScheduleCalendar,type WorkCalendar } from "../../../lib/assistantSchedules";
import type { OrganizationPresentation } from "../../../lib/skillCreatorApi";
import { useMutation,useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { decideCreatorAction, organizationCreatorEntry, skillCreatorEntry, type OrganizationAction } from "../../../lib/skillCreatorApi";

function PlainChanges({before,after}:{before:string;after:string}){
  const previous=before.split("\n"),next=after.split("\n");
  const common=previous.filter(value=>next.includes(value));
  const changedBefore=previous.filter(value=>!next.includes(value));
  const changedAfter=next.filter(value=>!previous.includes(value));
  const compact=common.length>0&&(changedBefore.length>0||changedAfter.length>0)&&new Set(previous).size===previous.length&&new Set(next).size===next.length;
  const block=(label:string,values:string[])=> <div><strong>{label}</strong><p className="whitespace-pre-wrap">{values.join("\n")||"None"}</p></div>;
  return <div className="creator-admin-diff">
    {!compact?<>{block("Before",previous)}<hr/>{block("After",next)}</>:<>
      {changedBefore.length>0&&block(changedAfter.length?"Before":"Removed",changedBefore)}
      {changedBefore.length>0&&changedAfter.length>0&&<hr/>}
      {changedAfter.length>0&&block(changedBefore.length?"After":"Added",changedAfter)}
      {common.join("\n").length>80?<details><summary>Unchanged ({common.length})</summary><p className="whitespace-pre-wrap">{common.join("\n")}</p></details>:block("Unchanged",common)}
    </>}
  </div>;
}
function Changes({presentation,before,after}:{presentation?:OrganizationPresentation;before:string;after:string}){
  if(presentation?.kind==="communication"){
    const {before:old,after:next,names}=presentation;
    const label=(id:string)=>names[id]??id;
    const added=next.recipients.filter(id=>!old.recipients.includes(id));const removed=old.recipients.filter(id=>!next.recipients.includes(id));const retained=next.recipients.filter(id=>old.recipients.includes(id));
    return <div className="creator-admin-diff">{old.enabled!==next.enabled&&<p><strong>Communication</strong> · {old.enabled?"Enabled → Disabled":"Disabled → Enabled"}</p>}{[["Granted",added],["Removed",removed],["Retained",retained]].filter(([,ids])=>(ids as string[]).length>0).map(([heading,ids])=><p key={heading as string}><strong>{heading as string}</strong> · {(ids as string[]).map(label).join(", ")}</p>)}</div>;
  }
  if(presentation?.kind==="schedules"){
    const matching=(row:ScheduleCalendar|WorkCalendar,others:(ScheduleCalendar|WorkCalendar)[])=>others.some(other=>JSON.stringify(row)===JSON.stringify(other));
    return <div className="creator-admin-diff">{presentation.legacyWake&&<p>Existing legacy wake: {presentation.legacyWake}</p>}{(["observation","work"] as const).map(group=>{
      const old=presentation.before[group];const next=presentation.after[group];
      const rows=[...old.filter(row=>!matching(row,next)).map(row=>({row,label:"Removed"})),...next.map(row=>({row,label:matching(row,old)?"Retained":"Added"}))];
      return <section key={group}><strong>{group==="work"?"Work schedule":"Observation schedule"}</strong>{rows.length?rows.map(({row,label},index)=><p key={index}><strong>{label}</strong> · {scheduleDescription(row)}{"brief" in row&&<> · {row.brief}</>}</p>):<p>No schedules</p>}</section>;
    })}</div>;
  }
  if(presentation?.kind==="document")return <div className="creator-admin-diff"><strong>Text to add</strong><p className="whitespace-pre-wrap">{presentation.addition}</p><details><summary>Before and after</summary><p className="whitespace-pre-wrap">{before||"Empty"}</p><hr/><p className="whitespace-pre-wrap">{after}</p></details></div>;
  if(presentation?.kind==="stage")return <p className="capitalize">{presentation.before} → {presentation.after}</p>;
  return <PlainChanges before={before} after={after}/>;
}
function settingsPath(id:string,section:string):string{
  const base="/org/assistants/"+encodeURIComponent(id);
  if(section==="learning"||section==="process")return base+"?tab="+section;
  return base+"?tab=settings&setting="+encodeURIComponent(section==="access"?"files":section);
}
export function CreatorAdminCard({action,chatId,draftId,busy}:{action:OrganizationAction;chatId:string;draftId:string;busy:boolean}){
  const cache=useQueryClient();
  const navigate=useNavigate();
  const decide=useMutation({mutationFn:({cardId,decision}:{cardId:string;decision:"approve"|"decline"})=>decideCreatorAction(chatId,cardId,decision),onSuccess:result=>{
    cache.setQueryData(["creator-workspace-summary",chatId],(previous:unknown)=>previous&&typeof previous==="object"?{...previous,organizationAction:result}:previous);
    if(result.status==="applied"){
      void cache.invalidateQueries({queryKey:["org"]});
      void cache.invalidateQueries({queryKey:["assistant-communication"]});
      void cache.invalidateQueries({queryKey:["assistant-chats"]});
      void cache.invalidateQueries({queryKey:["creator-team-status",draftId]});
    }
  }});
  if(action.status==="navigation")return <div className="chat-card chat-permission creator-admin-card" role="group" aria-label="Management workflow"><p>{action.message}</p><button type="button" className="chat-btn chat-btn-primary" disabled={busy} onClick={()=>navigate(action.section?settingsPath(action.assistantId,action.section):skillCreatorEntry(action.assistantId,assistantChatId(),"maintenance"),{state:{from:organizationCreatorEntry(draftId)}})}>{action.section?"Open settings":"Open whole-skill review"}</button></div>;
  if(action.status!=="pending")return <div className="chat-notice" role="status">{action.message}</div>;
  const card=action.card;
  return <div className="chat-card chat-permission creator-admin-card" role="group" aria-label="Organization change approval" data-testid="creator-admin-card">
    <div className="chat-card-head"><strong className="chat-card-title">{card.action} · {card.target}</strong></div>
    <div className="chat-card-preview creator-admin-preview" tabIndex={0}><Changes presentation={card.presentation} before={card.before} after={card.after}/></div>
    <p className="chat-card-desc">{card.consequence}</p>
    {decide.isError&&<p role="alert">The change could not be confirmed. Check the current setting before trying again.</p>}
    <div className="chat-actions"><button type="button" className="chat-btn chat-btn-deny" disabled={busy||decide.isPending||decide.isError} onClick={()=>decide.mutate({cardId:card.id,decision:"decline"})}>Decline</button><button type="button" className="chat-btn chat-btn-primary" disabled={busy||decide.isPending||decide.isError} onClick={()=>decide.mutate({cardId:card.id,decision:"approve"})}>{decide.isPending?"Checking…":"Approve"}</button></div>
  </div>;
}
