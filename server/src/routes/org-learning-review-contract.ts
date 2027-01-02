import { record,rev } from "./org-skill-creator-contract.js";

const digest=/^[a-f0-9]{32}$/;
const id=/^L(?:[1-9]\d?|100)$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const actions=["accept","edit","dismiss","defer"] as const;
const keys=(value:Record<string,unknown>,required:string[],optional:string[]=[])=>
  required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const matches=(value:unknown,pattern:RegExp):value is string=>typeof value==="string"&&pattern.test(value);
function session(raw:unknown) {
  if(!record(raw)||!keys(raw,["conversationId","references"],["review"])||!matches(raw.conversationId,uuid)||
    !Array.isArray(raw.references)||raw.references.length<1||raw.references.length>100)return null;
  const references:{id:string;fingerprint:string}[]=[];
  for(const ref of raw.references){
    if(!record(ref)||!keys(ref,["id","fingerprint"])||!matches(ref.id,id)||!matches(ref.fingerprint,digest))return null;
    references.push({id:ref.id,fingerprint:ref.fingerprint});
  }
  const ids=new Set(references.map(ref=>ref.id));
  if(ids.size!==references.length||new Set(references.map(ref=>ref.fingerprint)).size!==references.length)return null;
  const base={conversationId:raw.conversationId,references};
  if(raw.review===undefined)return base;
  const review=raw.review;
  if(!record(review)||!keys(review,["replyDigest","recommendations","open"])||!matches(review.replyDigest,digest)||
    typeof review.open!=="boolean"||!Array.isArray(review.recommendations)||review.recommendations.length!==references.length)return null;
  const recommendations=[];
  for(const row of review.recommendations){
    if(!record(row)||!keys(row,["id","action","reason"],["wording","topic"])||typeof row.id!=="string"||!ids.delete(row.id)||
      !actions.some(action=>action===row.action)||typeof row.reason!=="string"||!row.reason.length||row.reason.length>320||
      (row.action==="edit"?(typeof row.wording!=="string"||!row.wording.trim()||row.wording.length>600):row.wording!==undefined))return null;
    if(row.topic!==undefined&&(typeof row.topic!=="string"||row.topic.trim().length<2||row.topic.length>60||
      !/[\p{N}\p{L}]/u.test(row.topic)||/[\p{C}\p{Zl}\p{Zp}]/u.test(row.topic)))return null;
    recommendations.push({id:row.id,action:row.action,reason:row.reason,
      ...(typeof row.wording==="string"?{wording:row.wording}:{}),...(typeof row.topic==="string"?{topic:row.topic}:{})});
  }
  return {...base,review:{replyDigest:review.replyDigest,recommendations,open:review.open}};
}
export function learningReviewRequest(raw:unknown) {
  if(!record(raw)||typeof raw.assistantId!=="string")return null;
  if(raw.action==="reviewRead")return keys(raw,["action","assistantId"])?{action:raw.action,assistantId:raw.assistantId}:null;
  if(raw.action!=="reviewSave"||!keys(raw,["action","assistantId","revision","session"],["importLegacy"])||!rev(raw.revision)||
    (raw.importLegacy!==undefined&&(raw.importLegacy!==true||raw.revision!==0||raw.session===null)))return null;
  const value=raw.session===null?null:session(raw.session);
  if(raw.session!==null&&!value)return null;
  return {action:raw.action,assistantId:raw.assistantId,revision:raw.revision,session:value,...(raw.importLegacy===true?{importLegacy:true}:{})};
}
export function learningReviewReply(raw:unknown) {
  if(!record(raw)||!keys(raw,["revision","session","stale","omitted","conversationStarted"])||!rev(raw.revision)||
    !rev(raw.omitted)||raw.omitted>100||typeof raw.stale!=="boolean"||typeof raw.conversationStarted!=="boolean")return null;
  const value=raw.session===null?null:session(raw.session);
  if(raw.session!==null&&!value)return null;
  return {revision:raw.revision,session:value,stale:raw.stale,omitted:raw.omitted,conversationStarted:raw.conversationStarted};
}
