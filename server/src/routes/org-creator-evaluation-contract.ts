import { UUID } from "./org-assistant-chat-contract.js";
import { record, rev } from "./org-skill-creator-contract.js";

const id = (value:unknown): value is string => typeof value==="string" && UUID.test(value);
const word = (value:unknown, max:number): value is string =>
  typeof value==="string" && !!value.trim() && value.length<=max && !value.includes("\0");
const caseId = (value:unknown): value is string => typeof value==="string" && /^[A-Za-z0-9_-]{1,40}$/.test(value);
const keys = (value:Record<string,unknown>, required:string[], optional:string[] = []) =>
  required.every(key=>Object.hasOwn(value,key)) && Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const oneOf = <T extends string>(value:unknown, values:readonly T[]): value is T => values.some(item=>item===value);

function testCase(raw:unknown) {
  if (!record(raw) || !keys(raw,["id","input","expected","reason","required","challenge","assessment"],["learning"]) ||
      !caseId(raw.id) || !word(raw.input,2000) || !word(raw.expected,400) || !word(raw.reason,400) ||
      typeof raw.required!=="boolean" || typeof raw.challenge!=="boolean" || !oneOf(raw.assessment,["objective","human"] as const)) return null;
  const learning=raw.learning;
  if (learning!==undefined && (!record(learning)||!keys(learning,["line","hash"])||!rev(learning.line)||learning.line===0||
      typeof learning.hash!=="string"||! /^(?:[a-f0-9]{16})$/.test(learning.hash))) return null;
  return {id:raw.id,input:raw.input,expected:raw.expected,reason:raw.reason,required:raw.required,challenge:raw.challenge,
    assessment:raw.assessment,...(learning?{learning}: {})};
}
function testCases(value:unknown) {
  if (!Array.isArray(value)||value.length<2||value.length>8) return null;
  const cases=value.map(testCase);
  if (cases.some(item=>item===null)) return null;
  const checked=cases.filter(item=>item!==null);
  if (new Set(checked.map(item=>item.id.toLowerCase())).size!==checked.length || new Set(checked.map(item=>item.input.trim().replace(/\s+/gu," ").toLowerCase())).size!==checked.length ||
      !checked.some(item=>item.challenge&&item.required)||!checked.some(item=>!item.challenge)) return null;
  return checked;
}

export function evaluationRequest(raw:unknown) {
  if (!record(raw)||raw.action!=="evaluate"||typeof raw.assistantId!=="string"||! /^(?!you$)[a-z0-9][a-z0-9-]{0,63}$/.test(raw.assistantId)) return null;
  const common={action:"evaluate" as const,assistantId:raw.assistantId};
  const base=["action","assistantId","mode"];
  const only=(required:string[],optional:string[]=[])=>keys(raw,[...base,...required],optional);
  switch(raw.mode) {
    case "freeze": {
      const cases=testCases(raw.cases);
      return only(["permissionConfirmed","cases"])&&raw.permissionConfirmed===true&&cases?{...common,mode:raw.mode,permissionConfirmed:true,cases}:null;
    }
    case "read":
      return only([],["draftId","comparisonId"])&&(raw.draftId===undefined||id(raw.draftId))&&(raw.comparisonId===undefined||id(raw.comparisonId))?
        {...common,mode:raw.mode,...(raw.draftId?{draftId:raw.draftId}:{}),...(raw.comparisonId?{comparisonId:raw.comparisonId}:{})}:null;
    case "run":
      return only(["draftId","revision","assistantRevision","setId","comparisonId"])&&id(raw.draftId)&&rev(raw.revision)&&rev(raw.assistantRevision)&&id(raw.setId)&&id(raw.comparisonId)?
        {...common,mode:raw.mode,draftId:raw.draftId,revision:raw.revision,assistantRevision:raw.assistantRevision,setId:raw.setId,comparisonId:raw.comparisonId}:null;
    case "judge": {
      const judgements=raw.judgements;
      const votes=["pass","fail","uncertain"] as const;
      if (!only(["comparisonId","reportRevision","judgements"])||!id(raw.comparisonId)||!rev(raw.reportRevision)||!Array.isArray(judgements)||!judgements.length||judgements.length>8||
          !judgements.every(row=>record(row)&&keys(row,["id","left","right"])&&caseId(row.id)&&oneOf(row.left,votes)&&oneOf(row.right,votes))||
          new Set(judgements.map(row=>row.id)).size!==judgements.length) return null;
      return {...common,mode:raw.mode,comparisonId:raw.comparisonId,reportRevision:raw.reportRevision,judgements:judgements.map(row=>({id:row.id,left:row.left,right:row.right}))};
    }
    case "decline":
      return only(["comparisonId","reportRevision"])&&id(raw.comparisonId)&&rev(raw.reportRevision)?{...common,mode:raw.mode,comparisonId:raw.comparisonId,reportRevision:raw.reportRevision}:null;
    case "revoke":
      return only(["setId"])&&id(raw.setId)?{...common,mode:raw.mode,setId:raw.setId}:null;
    case "correction":
      return only(["assistantRevision","text"])&&rev(raw.assistantRevision)&&word(raw.text,600)?{...common,mode:raw.mode,assistantRevision:raw.assistantRevision,text:raw.text}:null;
    case "replay":
      return only(["comparisonId","assistantRevision","requestId"])&&id(raw.comparisonId)&&rev(raw.assistantRevision)&&id(raw.requestId)?{...common,mode:raw.mode,comparisonId:raw.comparisonId,assistantRevision:raw.assistantRevision,requestId:raw.requestId}:null;
    default: return null;
  }
}
const statuses=["running","incomplete","blind","eligible","blocked","stale","declined","applied","replayed"] as const;
const verdicts=["gain","loss","tie","uncertain"] as const;
const outcomes=["pass","fail","uncertain"] as const;
const sha = (value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const date = (value:unknown):value is string=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));

function comparison(raw:unknown) {
  if (!record(raw)||!id(raw.comparisonId)||!id(raw.setId)||(raw.draftId!==undefined&&!id(raw.draftId))||
      !oneOf(raw.status,statuses)||!rev(raw.reportRevision)||!word(raw.model,120)||!date(raw.createdAt)||!oneOf(raw.kind,["comparison","replay"] as const)) return null;
  return {comparisonId:raw.comparisonId,setId:raw.setId,...(raw.draftId?{draftId:raw.draftId}:{}),status:raw.status,reportRevision:raw.reportRevision,model:raw.model,createdAt:raw.createdAt,kind:raw.kind};
}
function side(raw:unknown) {
  if (!record(raw)||!sha(raw.digest)||typeof raw.elapsedMs!=="number"||!Number.isFinite(raw.elapsedMs)||raw.elapsedMs<0||
      typeof raw.costUsd!=="number"||!Number.isFinite(raw.costUsd)||raw.costUsd<0) return null;
  return {digest:raw.digest,elapsedMs:raw.elapsedMs,costUsd:raw.costUsd};
}
function arrayOf<T>(raw:unknown, parse:(value:unknown)=>T|null):T[]|null {
  if (!Array.isArray(raw)) return null;
  const result:T[]=[];
  for (const value of raw) {const row=parse(value);if(row===null)return null;result.push(row);}
  return result;
}

export function evaluationReply(raw:unknown, request:NonNullable<ReturnType<typeof evaluationRequest>>) {
  if (!record(raw)||!record(raw.evaluation)) return null;
  const data=raw.evaluation;
  const sets=arrayOf(data.sets,value=>{
    if (!record(value)||!id(value.setId)||typeof value.revoked!=="boolean")return null;
    const cases=testCases(value.cases);
    return cases?{setId:value.setId,revoked:value.revoked,cases}:null;
  });
  const comparisons=arrayOf(data.comparisons,comparison);
  const corrections=arrayOf(data.corrections,value=>{
    if(!record(value)||!word(value.skill,120)||!sha(value.digest)||!word(value.text,600)||!date(value.createdAt))return null;
    return {skill:value.skill,digest:value.digest,text:value.text,createdAt:value.createdAt};
  });
  if(!sets||!comparisons||!corrections||new Set(sets.map(set=>set.setId)).size!==sets.length||new Set(comparisons.map(item=>item.comparisonId)).size!==comparisons.length)return null;
  const scoped="draftId" in request&&request.draftId?comparisons.filter(item=>item.draftId===request.draftId):comparisons;
  const result={sets,comparisons:scoped,corrections};
  if(data.report===undefined) {
    if (["run", "replay", "judge", "decline"].includes(request.mode) || (request.mode==="read" && request.comparisonId)) return null;
    return result;
  }
  const rawReport=data.report;
  const meta=comparison(rawReport);
  if(!meta||!record(rawReport)||!word(rawReport.summary,32768)||!comparisons.some(item=>item.comparisonId===meta.comparisonId&&item.reportRevision===meta.reportRevision&&item.status===meta.status))return null;
  const expectedId=request.mode==="replay"?request.requestId:"comparisonId" in request?request.comparisonId:undefined;
  if(expectedId&&expectedId!==meta.comparisonId)return null;
  if("draftId" in request&&request.draftId!==undefined&&meta.draftId!==request.draftId)return null;
  const set=sets.find(item=>item.setId===meta.setId);
  const cases=arrayOf(rawReport.cases,value=>{
    if(!record(value)||!caseId(value.id)||!set?.cases.some(item=>item.id===value.id)||typeof value.left!=="string"||typeof value.right!=="string"||
        value.left.length>32768||value.right.length>32768||(value.verdict!==undefined&&!oneOf(value.verdict,verdicts)))return null;
    const hasOutcomes=value.leftOutcome!==undefined||value.rightOutcome!==undefined;
    if(hasOutcomes&&(!oneOf(value.leftOutcome,outcomes)||!oneOf(value.rightOutcome,outcomes)||!oneOf(value.verdict,verdicts)))return null;
    return {id:value.id,left:value.left,right:value.right,...(meta.status!=="blind"&&oneOf(value.verdict,verdicts)?{verdict:value.verdict}:{}),
      ...(meta.status!=="blind"&&oneOf(value.leftOutcome,outcomes)&&oneOf(value.rightOutcome,outcomes)?{leftOutcome:value.leftOutcome,rightOutcome:value.rightOutcome}:{})};
  });
  if(!set||!cases||new Set(cases.map(item=>item.id)).size!==cases.length)return null;
  if(set.revoked&&cases.length)return null;
  if(!set.revoked&&["blind","eligible","blocked","applied","replayed"].includes(meta.status)&&cases.length!==set.cases.length)return null;
  // During blind review, do not expose any side-specific metadata or native summary.
  if(meta.status==="blind") return {...result,report:{...meta,summary:"Instruction comparison only. Claude did not execute tools. Review both anonymous answers using the fixed criteria.",cases}};
  const current=rawReport.current===undefined?undefined:side(rawReport.current);
  const candidate=rawReport.candidate===undefined?undefined:side(rawReport.candidate);
  if(current===null||candidate===null)return null;
  return {...result,report:{...meta,summary:rawReport.summary,cases,...(current?{current}:{}),...(candidate?{candidate}:{})}};
}
