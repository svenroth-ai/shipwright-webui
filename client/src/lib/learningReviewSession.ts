import { reviewItems, reviewTopic, reviewTopicGroups, type Recommendation, type ReviewItem } from "./learningReview";
import type { ProposedDecisionEntry } from "./orgDecisionsApi";

export type ReviewReference=Pick<ReviewItem,"id"|"fingerprint">;
export type ReviewDraft={replyDigest:string;recommendations:Recommendation[];chosen:string[];open:boolean};
export type ReviewSession={conversationId:string;references:ReviewReference[];review?:ReviewDraft};

const digest=/^[a-f0-9]{32}$/;
const reviewId=/^L(?:[1-9]|[1-9][0-9]|100)$/;
const conversationId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const actions=["accept","edit","dismiss","defer"] as const;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);

export function parseReviewSession(raw:unknown):ReviewSession|undefined {
  if(!record(raw)||typeof raw.conversationId!=="string"||!conversationId.test(raw.conversationId)||
    !Array.isArray(raw.references)||!raw.references.length||raw.references.length>100)return;
  const references:ReviewReference[]=[];
  for(const ref of raw.references){
    if(!record(ref)||typeof ref.id!=="string"||!reviewId.test(ref.id)||typeof ref.fingerprint!=="string"||!digest.test(ref.fingerprint))return;
    references.push({id:ref.id,fingerprint:ref.fingerprint});
  }
  if(new Set(references.map(ref=>ref.id)).size!==references.length||new Set(references.map(ref=>ref.fingerprint)).size!==references.length)return;
  const session:ReviewSession={conversationId:raw.conversationId,references};
  if(raw.review===undefined)return session;
  const draft=raw.review;
  if(!record(draft)||typeof draft.replyDigest!=="string"||!digest.test(draft.replyDigest)||typeof draft.open!=="boolean"||
    !Array.isArray(draft.recommendations)||draft.recommendations.length!==references.length||!Array.isArray(draft.chosen))return;
  const ids=new Set(references.map(ref=>ref.id));
  const recommendations:Recommendation[]=[];
  for(const row of draft.recommendations){
    if(!record(row)||typeof row.id!=="string"||!ids.delete(row.id)||!actions.some(action=>action===row.action)||
      typeof row.reason!=="string"||row.reason.length>320||row.action==="edit"&&(typeof row.wording!=="string"||row.wording.length>600)||
      row.action!=="edit"&&row.wording!==undefined)return;
    const topic=reviewTopic(row.topic);
    recommendations.push({id:row.id,action:row.action as Recommendation["action"],reason:row.reason,
      ...(typeof row.wording==="string"?{wording:row.wording}:{}),...(topic?{topic}:{})});
  }
  const chosen=draft.chosen;
  if(new Set(chosen).size!==chosen.length||!chosen.every(id=>typeof id==="string"&&recommendations.some(row=>row.id===id&&row.action!=="defer")))return;
  return {...session,review:{replyDigest:draft.replyDigest,recommendations,chosen,open:draft.open}};
}

const storageKey=(id:string)=>`assistant-learning-review:${id}`;
export function readLocalReview(id:string):ReviewSession|undefined {
  try{return parseReviewSession(JSON.parse(sessionStorage.getItem(storageKey(id))??"null"));}catch{return;}
}
export function writeLocalReview(id:string,session:ReviewSession) {
  try{sessionStorage.setItem(storageKey(id),JSON.stringify(session));}catch{/* The current editor still retains its draft. */}
}
export function clearLocalReview(id:string) {
  try{sessionStorage.removeItem(storageKey(id));}catch{/* The local store may be unavailable. */}
}

export function matchingReviewItems(current:ReviewItem[],references:ReviewReference[]):ReviewItem[] {
  return references.flatMap(ref=>{
    const matches=current.filter(item=>item.fingerprint===ref.fingerprint);
    return matches.length===1?[{...matches[0],id:ref.id}]:[];
  });
}
export function exactReviewItems(current:ReviewItem[],references:ReviewReference[]):ReviewItem[]|undefined {
  const matched=matchingReviewItems(current,references);
  return matched.length===references.length?matched:undefined;
}

export function savedLearningTopics(id:string,entries:ProposedDecisionEntry[],session:ReviewSession|null=readLocalReview(id)??null) {
  if(!session?.review)return undefined;
  const items=matchingReviewItems(reviewItems(entries,id),session.references);
  const groups=reviewTopicGroups(session.review.recommendations);
  if(!items.length||!groups.some(group=>group.title&&!group.residual))return undefined;
  const topics:Record<string,{title?:string;action:Recommendation["action"]}>={};
  for(const group of groups)for(const row of group.rows){
    const item=items.find(candidate=>candidate.id===row.id);
    if(item)topics[item.fingerprint]={title:group.residual?undefined:group.title,action:row.action};
  }
  return topics;
}
const deviceDraftKey=(id:string)=>`assistant-learning-review-device-draft:${id}`;
export function readDeviceReview(id:string,revision:number,session:ReviewSession):ReviewSession|undefined {
  try{
    const raw=JSON.parse(sessionStorage.getItem(deviceDraftKey(id))??"null");
    if(raw?.revision!==revision)return;
    const draft=parseReviewSession(raw.session);
    if(!draft||draft.conversationId!==session.conversationId||
      !session.references.every(ref=>draft.references.some(row=>row.id===ref.id&&row.fingerprint===ref.fingerprint)))return;
    if(session.review&&draft.review?.replyDigest!==session.review.replyDigest)return;
    const ids=new Set(session.references.map(ref=>ref.id));
    return {...draft,references:session.references,review:draft.review?{...draft.review,
      recommendations:draft.review.recommendations.filter(row=>ids.has(row.id)),chosen:draft.review.chosen.filter(id=>ids.has(id))}:undefined};
  }catch{return;}
}
export function writeDeviceReview(id:string,revision:number,session:ReviewSession) {
  try{sessionStorage.setItem(deviceDraftKey(id),JSON.stringify({revision,session}));}catch{/* Keep the editor usable. */}
}
export function clearDeviceReview(id:string) {
  try{sessionStorage.removeItem(deviceDraftKey(id));}catch{/* Device storage may be unavailable. */}
}
