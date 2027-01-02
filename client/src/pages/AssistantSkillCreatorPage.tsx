import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LearningSkillDialog } from "../components/org/assistant/LearningSkill";
import { isConfirmedPersonalLearning } from "../components/org/assistant/AssistantLearnedLine";
import { fetchLearningList, learningKeys } from "../lib/learningsApi";
import { skillDraft, listCreatorDrafts } from "../lib/skillCreatorApi";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export default function AssistantSkillCreatorPage() {
  const {assistantId="",draftId=""}=useParams();
  const [params]=useSearchParams();
  const mode=params.get("mode");
  const validMode=mode==="improve"||mode==="learnings"||mode==="maintenance";
  const maintenance=mode==="maintenance";
  const valid=/^(?!you$)[a-z0-9][a-z0-9-]*$/.test(assistantId) && (draftId==="legacy"||UUID.test(draftId)) && validMode && (!maintenance || draftId !== "legacy");
  const scopedId=draftId==="legacy"?undefined:draftId;
  const navigate=useNavigate();
  const location=useLocation();
  const cache=useQueryClient();
  const profile="/org/assistants/"+encodeURIComponent(assistantId);
  const from=location.state?.from;
  const destination=typeof from==="string"&&/^\/org\/creator\/[a-f0-9-]{36}$/.test(from)?from:from==="/chat"?"/chat":profile;
  const close=()=>{
    void cache.invalidateQueries({queryKey:["assistant-creator-drafts"]});
    void cache.invalidateQueries({queryKey:["skill-creator-resume"]});
    navigate(destination,{replace:true});
  };
  const draft=useQuery({queryKey:["creator-entry",draftId],queryFn:()=>skillDraft({action:"read",...(scopedId?{draftId:scopedId}:{})}),enabled:valid,retry:false,gcTime:0});
  const list=useQuery({queryKey:learningKeys.list(assistantId),queryFn:()=>fetchLearningList(assistantId),enabled:valid&&!maintenance,retry:false});
  const catalogue=useQuery({queryKey:["assistant-creator-drafts"],queryFn:listCreatorDrafts,enabled:valid&&!!scopedId,retry:false});
  const data=draft.data;
  const hasDraft=!!data&&(!!data.source||!!data.workspace||!!data.base||!!data.messages.length||!!data.plan||!!data.folder);
  const mismatched=hasDraft && (data?.source?.assistantId!==assistantId || !!data?.maintenance!==maintenance);
  const listed=catalogue.data?.drafts.find(item=>item.draftId===scopedId);
  const incompatible=!!scopedId && catalogue.isSuccess && (catalogue.data.sourceDrafts!==true || (!!listed && listed.sourceAssistantId!==assistantId));
  const unavailable= !valid || mismatched || incompatible || (draft.isSuccess && draftId==="legacy" && !hasDraft);
  if(unavailable || draft.isError || (!maintenance && list.isError) || (!!scopedId&&catalogue.isError)) return <section className="page-container org-stack">
    <h1>Skill conversation</h1>
    <p role="alert">{unavailable?"This conversation does not belong to this assistant and selection. Open the correct draft from Chat or the assistant page.":"Could not load the saved conversation or confirmed learnings. Your draft is retained."}</p>
    {!unavailable && <button className="btn-outline" onClick={()=>{void draft.refetch();void list.refetch();if(scopedId)void catalogue.refetch();}}>Check again</button>}
    <Link className="btn-outline" to={destination}>Back</Link>
  </section>;
  if(!draft.isSuccess || (!maintenance && !list.isSuccess) || (!!scopedId&&!catalogue.isSuccess)) return <p role="status" className="org-note">Checking your skill conversation…</p>;
  const lines=maintenance ? [] : (list.data?.lines ?? []).filter(isConfirmedPersonalLearning);
  return <LearningSkillDialog key={draftId} id={assistantId} draftId={scopedId} initialMode={mode as "improve"|"learnings"|"maintenance"}
    lines={lines} initialRequest={typeof location.state?.teamRoleBrief==="string"?location.state.teamRoleBrief:undefined} resumeDraft={hasDraft?data:undefined} close={close} onActivated={()=>undefined}/>;
}
