import { decodeApiError } from "./externalApi";
import { parseReviewSession, type ReviewSession, type ReviewDraft } from "./learningReviewSession";

export type DurableReviewSession=Omit<ReviewSession,"review">&{review?:Omit<ReviewDraft,"chosen">};
export interface SavedLearningReview {
  revision:number;session:ReviewSession|null;stale:boolean;omitted:number;conversationStarted:boolean;
}
export function durableReviewSession(session:ReviewSession|null):DurableReviewSession|null {
  if(!session)return null;
  const {review,...base}=session;
  if(!review)return base;
  const {chosen:_chosen,...durable}=review;
  return {...base,review:{...durable,open:true}};
}
export function parseSavedLearningReview(value:unknown):SavedLearningReview {
  if(!value||typeof value!=="object")throw Error("Invalid saved review");
  const raw=value as Partial<SavedLearningReview>;
  if(!Number.isSafeInteger(raw.revision)||raw.revision!<0||!Number.isSafeInteger(raw.omitted)||raw.omitted!<0||raw.omitted!>100||
    typeof raw.stale!=="boolean"||typeof raw.conversationStarted!=="boolean"||raw.session===undefined)throw Error("Invalid saved review");
  const session=raw.session===null?null:parseReviewSession({...raw.session,...(raw.session.review?{review:{...raw.session.review,chosen:[]}}:{})});
  if(raw.session!==null&&!session)throw Error("Invalid saved review");
  return {revision:raw.revision!,session:session??null,stale:raw.stale,omitted:raw.omitted!,conversationStarted:raw.conversationStarted};
}
async function request(body:Record<string,unknown>):Promise<SavedLearningReview> {
  const response=await fetch("/api/org/assistant-chats/review",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!response.ok)throw await decodeApiError(response);
  return parseSavedLearningReview(await response.json());
}
export const fetchLearningReview=(assistantId:string)=>request({action:"reviewRead",assistantId});
export const saveLearningReview=(assistantId:string,revision:number,session:ReviewSession|null,importLegacy=false)=>
  request({action:"reviewSave",assistantId,revision,session:durableReviewSession(session),...(importLegacy?{importLegacy:true}:{})});
