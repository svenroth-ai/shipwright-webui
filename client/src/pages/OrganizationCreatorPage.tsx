import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CenteredChatLoading } from "../components/common/ChatLoading";
import { CreatorChat } from "../components/wizard/AssistantWizard/CreatorChat";
import { readCreatorSetup, saveCreatorSetup } from "../lib/skillCreatorApi";

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export default function OrganizationCreatorPage(){
  const {draftId=""}=useParams();
  return uuid.test(draftId)?<OrganizationConversation key={draftId} draftId={draftId}/>:<p role="alert">This conversation is unavailable. <Link to="/chat">Back to chats</Link></p>;
}
function OrganizationConversation({draftId}:{draftId:string}){
  const navigate=useNavigate();
  const cache=useQueryClient();
  const key=["assistant-creator-setup",draftId];
  const read=useQuery({queryKey:key,queryFn:()=>readCreatorSetup(draftId),retry:false});
  const start=useMutation({mutationFn:()=>saveCreatorSetup(draftId,read.data!.setupRevision,{purpose:"organization",title:"Assistant Creator"}),
    onSuccess:data=>{cache.setQueryData(key,data);void cache.invalidateQueries({queryKey:["assistant-creator-drafts"]});}});
  const attempted=useRef(false);
  useEffect(()=>{if(read.data&&read.data.setup===null&&!attempted.current){attempted.current=true;start.mutate();}},[read.data,start.mutate]);
  if(read.data?.setup?.purpose==="organization")return <CreatorChat draftId={draftId} organization back={()=>navigate("/chat")}/>;
  if(read.isError||start.isError||read.data?.setup&&read.data.setup.purpose!=="organization")return <div className="org-card grid gap-3" role="alert"><p>This organization conversation could not be opened. Your saved draft is unchanged.</p><button className="btn-outline" onClick={()=>{attempted.current=false;start.reset();void read.refetch();}}>Check again</button><Link to="/chat">Back to chats</Link></div>;
  return <CenteredChatLoading text="Opening Assistant Creator…"/>;
}
