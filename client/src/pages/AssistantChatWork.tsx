import { MenuSelect } from "../components/common/MenuSelect";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Clock3, FileText, ChevronRight } from "lucide-react";
import { useMutation,useQuery } from "@tanstack/react-query";
import { AssistantItemDialog } from "../components/assistant-items/AssistantItemDialog";
import { useExternalTask } from "../hooks/useExternalTasks";
import { useAssistantItems } from "../components/assistant-items/useAssistantItems";
import { DocumentMarkdown } from "../components/external/SmartViewer/DocumentMarkdown";
import { FormDialog } from "../components/common/FormDialog";
import {
  assistantChatId, assignAssistantWork, saveAssistantChatContext,previewAssistantChatOutput,
  type AssistantChatContext, type AssistantChatRead, type AssistantChatWork,
} from "../lib/assistantChatApi";

type Assistant = { id: string; name: string };
const labels: Record<AssistantChatWork["status"],string> = {
  proposed:"Waiting for your approval", refused:"Not accepted", open:"Assigned",
  working:"In progress", returned:"Returned for review", closed:"Completed", revoked:"Access revoked",
};
const dialogClass = "fixed left-1/2 top-1/2 z-50 w-[min(32rem,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white shadow-xl";

function WorkDecision({itemId,changed}: {itemId:string;changed:()=>void}) {
  const {items,isPending,error}=useAssistantItems();
  const [open,setOpen]=useState(false);
  const item=items.find(row=>row.itemId===itemId);
  useEffect(()=>{if(open && !item && !isPending && !error){setOpen(false);changed();}},[open,item,isPending,error,changed]);
  if(!item)return <Link to="/inbox">{isPending?"Checking approval…":"Open Inbox"}</Link>;
  return <><button type="button" className="btn-outline" onClick={()=>setOpen(true)}>Review decision</button>{open&&<AssistantItemDialog item={item} profile onClose={()=>setOpen(false)}/>}</>;
}

function WorkTaskLink({taskId}:{taskId:string}) {
  const task=useExternalTask(taskId);
  return task.isSuccess && task.data.leadTaskKind!=="wake" ? <Link to={`/tasks/${encodeURIComponent(taskId)}`}>Open task</Link> : null;
}

export function ConversationWork({read, assistants, changed,requestAssignment,requestPreview,onPreviewChange}: {read:AssistantChatRead; assistants:Assistant[]; changed:()=>void;requestAssignment?:number;requestPreview?:string;onPreviewChange:(outputId?:string)=>void}) {
  const previewId=requestPreview;
  const preview=useQuery({queryKey:["assistant-chat-preview",read.conversation.conversationId,previewId],queryFn:()=>previewAssistantChatOutput(read.conversation.conversationId,previewId!),enabled:!!previewId&&read.work.some(work=>work.approvedOutputId===previewId),retry:false,staleTime:0,refetchOnMount:"always"});
  const [assigning,setAssigning] = useState(false);
  const [target,setTarget] = useState("");
  const [brief,setBrief] = useState("");
  const [requestId,setRequestId] = useState(assistantChatId);
  const messages = read.turns.slice(-10).flatMap(turn => [
    {id: `${turn.turnId}:user`, text: turn.text, author: "You"},
    ...(turn.status === "completed" && turn.reply ? [{id: `${turn.turnId}:reply`, text: turn.reply, author: "Assistant"}] : []),
  ]).filter(message => message.text.length > 0 && message.text.length <= 2000).reverse();
  function openAssignment() {
    if (mutation.isPending) return;
    if (!brief && !target) {
      const recent = read.turns.filter(turn => turn.text.length > 0 && turn.text.length <= 2000).at(-1);
      setBrief(recent?.text ?? "");
      setRequestId(assistantChatId());
    }
    setAssigning(true);
  }
  useEffect(()=>{if(requestAssignment!==undefined)openAssignment();},[requestAssignment]);
  const available = assistants.filter(assistant => read.targets.includes(assistant.id));
  const mutation = useMutation({
    mutationFn: () => assignAssistantWork(read.conversation.conversationId,read.conversation.revision,requestId,target,brief.trim()),
    onSuccess: () => { setAssigning(false); setBrief(""); setTarget(""); setRequestId(assistantChatId()); changed(); },
  });
  if (previewId) return <section className="assistant-chat-result" aria-label="Smart Viewer">
      <header className="assistant-chat-result-head"><div><h3>{preview.data?.name ?? "Approved result"}</h3><small>Smart Viewer · Approved version</small></div><button type="button" aria-label="Close result" onClick={()=>onPreviewChange()}>Close</button></header>
      {preview.isFetching?<p role="status">Verifying latest approved version…</p>:preview.isError||!read.work.some(work=>work.approvedOutputId===previewId)?<p role="alert">The approved file is unavailable or has changed. Please review its current version.</p>:preview.data?<div className="assistant-chat-result-document">{preview.data.format==="markdown"?<DocumentMarkdown text={preview.data.text} isolatedSnapshot/>:<pre className="whitespace-pre-wrap break-words">{preview.data.text}</pre>}</div>:null}
    </section>;
  return <section className="assistant-chat-work" aria-label="Work from this conversation">
    <header><h3>Work</h3>{available.length > 0 && !read.stale && !read.conversation.archived && <button type="button" onClick={openAssignment}>Assign work</button>}</header>
    {read.work.length === 0 && <p>No assignments yet.</p>}
    {read.work.map(work => <div key={work.id} className="assistant-chat-work-detail">
      <details>
        <summary><span><strong>{assistants.find(a=>a.id===work.assignee)?.name ?? "Assistant"}</strong><small>{labels[work.status]}</small></span><ChevronRight size={17} aria-hidden="true"/></summary>
        <p>{work.brief}</p>{work.progress&&<p>{work.progress}</p>}
        {work.taskId&&<WorkTaskLink taskId={work.taskId}/>}
      </details>
      {work.itemId&&<WorkDecision itemId={work.itemId} changed={changed}/>}
      {work.approvedOutputId&&<button type="button" className="btn-outline" onClick={()=>onPreviewChange(work.approvedOutputId)}>View approved result</button>}
    </div>)}
    {assigning && <FormDialog ground="leadwright" className={dialogClass} open onOpenChange={open => { if (!mutation.isPending) setAssigning(open); }} title="Assign work" subtitle="Choose who should do the work and confirm the exact brief." testId="assistant-chat-assign">
      <form className="assistant-chat-new-fields" onSubmit={event=>{event.preventDefault(); if (!mutation.isPending && available.some(a => a.id === target) && brief.trim()) mutation.mutate();}}>
        <label>Assign to<MenuSelect aria-label="Assign to" className="org-control" value={target} disabled={mutation.isPending} onChange={nextValue => {setTarget(nextValue);setRequestId(assistantChatId());}}><option value="">Choose an assistant</option>{available.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</MenuSelect></label>
        {read.turns.length>0&&<label>Use a conversation message<MenuSelect aria-label="Use a conversation message" className="org-control" value="" disabled={mutation.isPending} onChange={nextValue => {const chosen=messages.find(message=>message.id===nextValue);if(chosen){setBrief(chosen.text);setRequestId(assistantChatId());}}}><option value="">Choose a message</option>{messages.map(message=><option key={message.id} value={message.id}>{message.author}: {message.text.slice(0,90)}</option>)}</MenuSelect></label>}
        <label>Assignment<textarea rows={5} value={brief} maxLength={2000} disabled={mutation.isPending} onChange={event=>{setBrief(event.target.value);setRequestId(assistantChatId());}}/></label>
        {mutation.isError && <p role="alert">The assignment could not be confirmed. Check your permissions or try again with the same brief.</p>}
        <button type="submit" className="btn-primary" disabled={!available.some(a=>a.id===target)||!brief.trim()||mutation.isPending}>Confirm assignment</button>
      </form>
    </FormDialog>}
  </section>;
}

export function ConversationWorkUpdates({work,assistants,openDetails,openResult}:{
  work:AssistantChatWork[];assistants:Assistant[];openDetails:()=>void;openResult:(outputId:string)=>void;
}) {
  if (!work.length) return null;
  const completed=work.filter(item=>item.status==="closed").length;
  return <section className="assistant-chat-work-updates" aria-label="Work updates">
    <div className="assistant-chat-work-summary">
      <header><strong>Work</strong><span>{completed} of {work.length} complete</span><button type="button" className="assistant-chat-details-link" onClick={openDetails}>Details <ChevronRight size={15} aria-hidden="true"/></button></header>
      <ul>{work.map(item=><li key={item.id}>
        {item.status==="closed"?<CheckCircle2 size={16} className="assistant-chat-work-done" aria-hidden="true"/>:<Clock3 size={16} aria-hidden="true"/>}
        <span className="assistant-chat-work-short"><span title={item.brief}>{item.brief}</span><small>{assistants.find(assistant=>assistant.id===item.assignee)?.name ?? "Assistant"} · {labels[item.status]}</small></span>
        {item.itemId&&<button type="button" className="assistant-chat-details-link" onClick={openDetails}>Review</button>}
      </li>)}</ul>
    </div>
    {work.filter(item=>item.approvedOutputId).map(item=><button key={item.id} type="button" className="assistant-chat-result-link" onClick={()=>openResult(item.approvedOutputId!)}>
      <FileText size={20} aria-hidden="true"/><span><strong>View approved result</strong><small>{assistants.find(assistant=>assistant.id===item.assignee)?.name ?? "Assistant"} · Verified version</small></span><ChevronRight size={17} aria-hidden="true"/>
    </button>)}
  </section>;
}

export function ContextEditor({context, assistants, onClose, onSaved}: {context?:AssistantChatContext;assistants:Assistant[];onClose:()=>void;onSaved:(context:AssistantChatContext)=>void}) {
  const [draft,setDraft] = useState<AssistantChatContext>(()=>context ?? {contextId:assistantChatId(),revision:0,name:"",brief:"",assistantIds:[],references:[]});
  const [references,setReferences] = useState(draft.references.join("\n"));
  const mutation = useMutation({
    mutationFn:()=>saveAssistantChatContext({...draft,name:draft.name.trim(),references:references.split(/\r?\n/).map(value=>value.trim()).filter(Boolean)}),
    onSuccess:result=>onSaved(result.context),
  });
  return <FormDialog ground="leadwright" className={dialogClass} open onOpenChange={open=>{if(!open&&!mutation.isPending)onClose();}} title={context ? "Edit context" : "New context"} subtitle="Share useful product or work background with selected assistants." testId="assistant-chat-context">
    <form className="assistant-chat-new-fields" onSubmit={event=>{event.preventDefault();mutation.mutate();}}>
      <label>Name<input required value={draft.name} maxLength={120} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>
      <label>Background<textarea rows={4} value={draft.brief} maxLength={6000} placeholder="Purpose, audience, typical use…" onChange={event=>setDraft({...draft,brief:event.target.value})}/></label>
      <fieldset><legend>Assistants with this context</legend>{assistants.map(assistant=><label className="assistant-chat-context-checkbox" key={assistant.id}><input type="checkbox" checked={draft.assistantIds.includes(assistant.id)} onChange={event=>setDraft({...draft,assistantIds:event.target.checked?[...draft.assistantIds,assistant.id]:draft.assistantIds.filter(id=>id!==assistant.id)})}/>{assistant.name}</label>)}</fieldset>
      <label>Reference files (optional)<textarea rows={3} value={references} placeholder="product-brief.md" onChange={event=>setReferences(event.target.value)}/><small>One relative Markdown or text path per line. Existing assistant permissions apply.</small></label>
      {mutation.isError && <p role="alert">Could not save this context. Check the selected assistants and references or reload the latest version.</p>}
      <button type="submit" className="btn-primary" disabled={!draft.name.trim()||draft.assistantIds.length===0||mutation.isPending}>Save context</button>
    </form>
  </FormDialog>;
}
