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
  return <Sheet title="Its job" testId="assistant-job-summary" bare studio caption={<button type="button" className="assistant-summary-link" onClick={onDetails}>View skill</button>}>
    {current?.purpose ? <button type="button" className="assistant-summary-row" onClick={onDetails}>
      <ProfileRowContent icon={Layers} title={current.purpose} description={[
        current.capabilities.length > 0 ? `${current.capabilities.length} ${current.capabilities.length === 1 ? "capability" : "capabilities"}` : "",
        contexts.map(item=>item.name).join(" · "),
      ].filter(Boolean).join(" · ")} />
    </button> : overview.isPending ? <SheetNote testId="assistant-job-summary-loading">Loading purpose…</SheetNote> : <SheetNote testId="assistant-job-summary-unavailable">{overview.isError ? "The skill overview could not be loaded." : "No purpose described yet."}</SheetNote>}
    {!current?.purpose && contexts.length>0 && <Link className="assistant-summary-row" to={`/chat?assistant=${encodeURIComponent(view.id)}`}><ProfileRowContent icon={Folder} title="Product contexts" description={contexts.map(item=>item.name).join(" · ")} /></Link>}

  </Sheet>;
}

export function LearningAttention({count,onReview}:{count:number;onReview:()=>void}) {
  if(!count)return null;
  return <button type="button" className="assistant-summary-row" onClick={onReview}><ProfileRowContent icon={BookOpen} title={count + (count === 1 ? " new learning" : " new learnings")} description="Choose where it belongs" /></button>;
}
