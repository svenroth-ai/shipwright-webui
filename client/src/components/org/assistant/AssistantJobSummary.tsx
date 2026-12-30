import { useQuery } from "@tanstack/react-query";
import { assistantKeys, fetchAssistantSkillOverview, type AssistantPageView } from "../../../lib/assistantApi";
import { assistantChatKey, listAssistantChats } from "../../../lib/assistantChatApi";
import { Sheet, SheetNote } from "./assistantBits";
import { ChevronRight } from "lucide-react";

export function AssistantJobSummary({view,onDetails}:{view:AssistantPageView;onDetails:()=>void}) {
  const overview=useQuery({queryKey:[...assistantKeys.overview(view.id),view.skill],queryFn:({signal})=>fetchAssistantSkillOverview(view.id,view.skill,signal),retry:false,refetchOnWindowFocus:false});
  const chats=useQuery({queryKey:[...assistantChatKey,"list","",false],queryFn:()=>listAssistantChats(),retry:false});
  const current=overview.data?.skill===view.skill ? overview.data.intent : undefined;
  const contexts=chats.data?.contexts.filter(item=>item.assistantIds.includes(view.id))??[];
  return <Sheet title="Its job" testId="assistant-job-summary" bare caption={<button type="button" className="assistant-summary-link" onClick={onDetails}>View skill</button>}>
    {current?.purpose ? <p className="assistant-summary-purpose">{current.purpose}</p> : overview.isPending ? <SheetNote testId="assistant-job-summary-loading">Loading purpose…</SheetNote> : <SheetNote testId="assistant-job-summary-unavailable">{overview.isError ? "The skill overview could not be loaded." : "No purpose described yet."}</SheetNote>}
    {current && current.capabilities.length>0 && <button type="button" className="assistant-summary-row" onClick={onDetails}><span><strong>Capabilities</strong><small>{current.capabilities.length} {current.capabilities.length===1?"capability":"capabilities"}</small></span><ChevronRight size={17} aria-hidden="true"/></button>}
    {contexts.length>0 && <div className="assistant-summary-row"><span><strong>Product and work contexts</strong><small>{contexts.map(item=>item.name).join(" · ")}</small></span></div>}
  </Sheet>;
}

export function LearningAttention({count,onReview}:{count:number;onReview:()=>void}) {
  if(!count)return null;
  return <button type="button" className="assistant-summary-row" onClick={onReview}><span><strong>Review {count} {count===1?"learning":"learnings"}</strong><small>Review confirmed learnings</small></span><ChevronRight size={17} aria-hidden="true"/></button>;
}
