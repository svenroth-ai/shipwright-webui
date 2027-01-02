import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { ApiError } from "../../../lib/externalApi";
import { skillEvaluation, type EvaluationCase, type EvaluationReport, type EvaluationVote, type EvaluationRequest, type EvaluationState } from "../../../lib/skillEvaluationApi";

const nativeEvaluationBusy=(error:unknown)=>error instanceof ApiError&&error.payload.reason==="creator-evaluation-busy";
const evaluationKey=(assistantId:string,draftId?:string,revision?:number)=>["skill-evaluation",assistantId,draftId,revision] as const;

function blankCase(index:number):EvaluationCase {
  return {id:"case-"+index,input:"",expected:"",reason:"",assessment:"objective",required:true,challenge:index===2};
}

export function useComparisonCaseDraft() {
  const [cases,setCases]=useState<EvaluationCase[]>(()=>[blankCase(1),blankCase(2)]);
  const [confirmed,setConfirmed]=useState(false);
  const [sequence,setSequence]=useState(3);
  const [activeCase,setActiveCase]=useState<string|undefined>("case-1");
  const reset=()=>{setCases([blankCase(1),blankCase(2)]);setConfirmed(false);setSequence(3);setActiveCase("case-1");};
  const add=()=>{setCases(previous=>[...previous,blankCase(sequence)]);setActiveCase("case-"+sequence);setSequence(sequence+1);setConfirmed(false);};
  return {cases,setCases,confirmed,setConfirmed,activeCase,setActiveCase,reset,add};
}
export type ComparisonVotes=Record<string,{left?:EvaluationVote;right?:EvaluationVote}>;
function voteKey(assistantId:string|undefined,report:EvaluationReport) {return `${assistantId}:${report.comparisonId}:${report.reportRevision}`;}

export function useSkillEvaluation(assistantId:string|undefined,draftId?:string,revision?:number,enabled=true) {
  const cache=useQueryClient();
  const caseDraft=useComparisonCaseDraft();
  const [adding,setAdding]=useState(false);
  const [chosen,setChosen]=useState<string|null>();
  const [revoke,setRevoke]=useState<string>();
  const [votes,setVotes]=useState<Record<string,ComparisonVotes>>({});
  const votesFor=(report:EvaluationReport)=>votes[voteKey(assistantId,report)]??{};
  const vote=(report:EvaluationReport,id:string,side:"left"|"right",value:EvaluationVote)=>{
    const key=voteKey(assistantId,report);
    setVotes(previous=>({...previous,[key]:{...previous[key],[id]:{...previous[key]?.[id],[side]:value}}}));
  };
  const [expanded,setExpanded]=useState(false);
  const key=evaluationKey(assistantId??"",draftId,revision);
  const read=useQuery({queryKey:key,queryFn:()=>skillEvaluation(assistantId!,{mode:"read",...(draftId?{draftId}:{})}),retry:false,
    enabled:!!assistantId&&enabled,refetchOnWindowFocus:true,refetchInterval:query=>query.state.data?.report?.status==="running"||nativeEvaluationBusy(query.state.error)?3000:false});
  const [reportId,setReportId]=useState<string>();
  const report=useQuery({queryKey:[...key,"report",reportId],queryFn:()=>skillEvaluation(assistantId!,{mode:"read",...(draftId?{draftId}:{}),comparisonId:reportId!}),
    enabled:!!assistantId&&!!reportId&&enabled,retry:false,refetchInterval:query=>query.state.data?.report?.status==="running"||nativeEvaluationBusy(query.state.error)?3000:false});
  const change=useMutation({mutationFn:(request:Exclude<EvaluationRequest,{mode:"read"}>)=>skillEvaluation(assistantId!,request),retry:false,
    onSuccess:(state,request)=>{
      // The mutation can return an assistant-level catalogue. Re-read the
      // exact draft before using its report for activation.
      if(!draftId)cache.setQueryData<EvaluationState>(key,state);
      if(state.report&&(request.mode==="run"||request.mode==="replay"||request.mode==="judge"||request.mode==="decline"))setReportId(state.report.comparisonId);
    },
    onSettled:()=>{void cache.invalidateQueries({queryKey:["skill-evaluation",assistantId]});}
  });
  const unsupported=read.error instanceof ApiError&&read.error.code==="creator_evaluation_unsupported";
  const waiting=nativeEvaluationBusy(read.error)||nativeEvaluationBusy(report.error);
  const latest=read.data?.report;
  const visibleReport=reportId?report.data?.report:latest;
  const showingCurrent=!!latest&&visibleReport?.comparisonId===latest.comparisonId&&visibleReport.reportRevision===latest.reportRevision&&!report.isFetching&&!report.isError;
  const linked=!!draftId&&!!read.data?.comparisons.some(comparison=>comparison.draftId===draftId&&comparison.kind==="comparison");
  const permitted=unsupported||(!read.isPending&&!read.isError&&!read.isFetching&&!change.isPending&&
    (!linked || latest?.status==="eligible"&&latest.draftId===draftId&&showingCurrent));
  return {read,report,reportId,setReportId,change,unsupported,linked,permitted,waiting,caseDraft,adding,setAdding,chosen,setChosen,revoke,setRevoke,expanded,setExpanded,votesFor,vote,showingCurrent,latest,
    comparisonId:linked&&permitted?latest?.comparisonId:undefined,comparisonRevision:linked&&permitted?latest?.reportRevision:undefined,
    data:read.data,visibleReport};
}
export type SkillEvaluationController=ReturnType<typeof useSkillEvaluation>;

// A request that might have reached the native evaluator must reuse the same
// idempotency key on manual retry. Successful terminal results clear it.
const temporaryAttempts=new Map<string,string>();
export function evaluationAttempt(scope:string, completedIds:readonly string[]=[]):string {
  const key="creator-evaluation-attempt:"+scope;
  try {
    const previous=sessionStorage.getItem(key);
    if(previous&&!completedIds.includes(previous))return previous;
    const next=assistantChatId();
    sessionStorage.setItem(key,next);
    return next;
  } catch {
    const previous=temporaryAttempts.get(key);
    if(previous&&!completedIds.includes(previous))return previous;
    const next=assistantChatId();
    temporaryAttempts.set(key,next);
    return next;
  }
}
