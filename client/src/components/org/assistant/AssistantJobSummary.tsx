import { useQuery } from "@tanstack/react-query";
import { assistantKeys, fetchAssistantSkillOverview, type AssistantPageView } from "../../../lib/assistantApi";
import { assistantChatKey, listAssistantChats } from "../../../lib/assistantChatApi";
import { ProfileRowContent, Sheet, SheetNote } from "./assistantBits";
import { BookOpen, Folder, Layers } from "lucide-react";
import { Link } from "react-router-dom";

export function AssistantJobSummary({view,onDetails}:{view:AssistantPageView;onDetails:()=>void}) {
  const overview=useQuery({queryKey:[...assistantKeys.overview(view.id),view.skill],queryFn:({signal})=>fetchAssistantSkillOverview(view.id,view.skill,signal),retry:false,refetchOnWindowFocus:false});
  const chats=useQuery({queryKey:[...assistantChatKey,"list","",false],queryFn:()=>listAssistantChats(),retry:false});
  const current=overview.data?.skill===view.skill ? overview.data.intent : undefined;
  const contexts=chats.data?.contexts.filter(item=>item.assistantIds.includes(view.id))??[];
  return <Sheet title="Its job" testId="assistant-job-summary" bare caption={<button type="button" className="assistant-summary-link" onClick={onDetails}>View skill</button>}>
    {current?.purpose ? <p className="assistant-summary-purpose">{current.purpose}</p> : overview.isPending ? <SheetNote testId="assistant-job-summary-loading">Loading purpose…</SheetNote> : <SheetNote testId="assistant-job-summary-unavailable">{overview.isError ? "The skill overview could not be loaded." : "No purpose described yet."}</SheetNote>}
    {current && current.capabilities.length>0 && <button type="button" className="assistant-summary-row" onClick={onDetails}><ProfileRowContent icon={Layers} title="Capabilities" description={`${current.capabilities.length} ${current.capabilities.length === 1 ? "capability" : "capabilities"}`} /></button>}
    {contexts.length>0 && <Link className="assistant-summary-row" to={`/chat?assistant=${encodeURIComponent(view.id)}`}><ProfileRowContent icon={Folder} title="Product contexts" description={contexts.map(item=>item.name).join(" · ")} /></Link>}
  </Sheet>;
}

export function LearningAttention({count,onReview}:{count:number;onReview:()=>void}) {
  if(!count)return null;
  return <button type="button" className="assistant-summary-row" onClick={onReview}><ProfileRowContent icon={BookOpen} title={`Review ${count} ${count === 1 ? "learning" : "learnings"}`} description="Choose where each learning belongs" /></button>;
}
