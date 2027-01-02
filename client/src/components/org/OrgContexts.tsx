import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { Link } from "react-router-dom";
import { assistantChatKey, listAssistantChats, saveAssistantChatContext, type AssistantChatContext } from "../../lib/assistantChatApi";
import { fetchOrgChart, type OrgChartView } from "../../lib/orgApi";
import { ContextEditor } from "./ContextEditor";
import { ProfileRowContent } from "./assistant/assistantBits";
import { ApiError } from "../../lib/externalApi";

function useContexts() {
  return useQuery({queryKey:[...assistantChatKey,"list","",false],queryFn:()=>listAssistantChats(),retry:false});
}

function contextLabel(context:AssistantChatContext, assistants:Record<string,{name:string}>): string {
  const assigned = context.assistantIds.map(id=>assistants[id]?.name).filter(Boolean);
  return assigned.length === context.assistantIds.length && assigned.length ? assigned.join(", ") : context.assistantIds.length ? `${context.assistantIds.length} linked assistants` : "No assistants assigned";
}

export function OrgContexts({chart}: {chart?:OrgChartView}) {
  const fallbackChart = useQuery({queryKey:["org","chart"],queryFn:fetchOrgChart,enabled:!chart,retry:false});
  const leads = (chart??fallbackChart.data)?.leads;
  const assistants = Object.entries(leads??{}).map(([id,lead])=>({id,name:lead.name}));
  const contexts = useContexts();
  const cache = useQueryClient();
  const [editing,setEditing]=useState<{value?:AssistantChatContext}>();
  if(contexts.isPending||(!leads&&fallbackChart.isPending))return <p role="status">Loading contexts…</p>;
  if(contexts.isError||!leads)return <p role="alert">Could not load contexts. <button type="button" className="btn-outline" onClick={()=>{void contexts.refetch();if(!leads)void fallbackChart.refetch();}}>Try again</button></p>;
  return <div className="grid gap-4 [&_.assistant-row-copy]:flex-1" data-testid="org-contexts">
    <p>Give selected assistants reusable product or work background, along with its documents and references.</p>
    {contexts.data.contexts.length===0&&<p className="org-meta">No contexts yet.</p>}
    <div className="org-actions"><button type="button" className="btn-primary" onClick={()=>setEditing({})}>New context</button></div>
    {contexts.data.contexts.map(context=><button key={context.contextId} type="button" className="assistant-summary-row w-full" onClick={()=>setEditing({value:context})}>
      <ProfileRowContent icon={BookOpen} title={context.name} description={`${contextLabel(context,leads)}${context.documents?.length ? ` · ${context.documents.length} document${context.documents.length===1?"":"s"}` : ""}`}/>
    </button>)}
    {editing&&<ContextEditor key={editing.value?.contextId??"new"} context={editing.value} assistants={assistants} documentsSupported={contexts.data.contextDocumentsVersion===1} onClose={()=>setEditing(undefined)} onSaved={()=>{setEditing(undefined);void cache.invalidateQueries({queryKey:assistantChatKey});}}/>}
  </div>;
}

export function AssistantContextAssignments({assistantId}: {assistantId:string}) {
  const contexts=useContexts();
  const cache=useQueryClient();
  const change=useMutation({mutationFn:({context,assigned}:{context:AssistantChatContext;assigned:boolean})=>saveAssistantChatContext({
    ...context,documents:undefined,assistantIds:assigned?[...context.assistantIds,assistantId]:context.assistantIds.filter(id=>id!==assistantId),
  }),onSuccess:()=>cache.invalidateQueries({queryKey:assistantChatKey})});
  if(contexts.isPending)return <p role="status">Loading contexts…</p>;
  if(contexts.isError)return <p role="alert">Could not load contexts. <button type="button" className="btn-outline" onClick={()=>void contexts.refetch()}>Try again</button></p>;
  const supported = contexts.data.contextDocumentsVersion===1;
  return <div className="org-stack" data-testid="assistant-context-assignments">
    <p>Assigned contexts are available for this assistant’s work. Referenced files still require its own access.</p>
    {contexts.data.contexts.length===0&&<p>No contexts have been created.</p>}
    {contexts.data.contexts.map(context=>{
      const assigned=context.assistantIds.includes(assistantId);
      const canRemove=supported||context.assistantIds.length>1;
      return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] py-3" key={context.contextId}><span className="grid min-w-0 gap-1"><strong>{context.name}</strong><small className="org-meta">{assigned?"Assigned":"Available"}</small></span>
        <button type="button" className="btn-outline btn-row-level" disabled={change.isPending||(assigned&&!canRemove)} aria-label={`${assigned?"Remove":"Assign"} ${context.name}`} onClick={()=>change.mutate({context,assigned:!assigned})}>{assigned?"Remove":"Assign"}</button></div>;
    })}
    {change.isError&&<p role="alert">{change.error instanceof ApiError&&change.error.status===412?"The context changed elsewhere. Check the current assignment and try again.":"Could not change this context assignment."} <button type="button" className="btn-outline" onClick={()=>void contexts.refetch()}>Check again</button></p>}
    <Link to="/org?tab=shared&shared=contexts" className="btn-outline btn-row-level">Manage contexts</Link>
  </div>;
}
