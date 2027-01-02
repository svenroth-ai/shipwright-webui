import { decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";
import type { CreatorLearningRef } from "./skillCreatorApi";

export type EvaluationCase = {
  id:string; input:string; expected:string; reason:string; required:boolean; challenge:boolean; assessment:"objective"|"human"; learning?:CreatorLearningRef;
};
export type EvaluationStatus = "running"|"incomplete"|"blind"|"eligible"|"blocked"|"stale"|"declined"|"applied"|"replayed";
export type EvaluationVote = "pass"|"fail"|"uncertain";
export type EvaluationJudgement = {id:string;left:EvaluationVote;right:EvaluationVote};
export type EvaluationSet = {setId:string;revoked:boolean;cases:EvaluationCase[]};
export type EvaluationComparison = {comparisonId:string;setId:string;draftId?:string;status:EvaluationStatus;reportRevision:number;model:string;createdAt:string;kind:"comparison"|"replay"};
type EvaluationSide = {digest:string;elapsedMs:number;costUsd:number};
export type EvaluationReport = EvaluationComparison & {summary:string;cases:{id:string;left:string;right:string;verdict?:"gain"|"loss"|"tie"|"uncertain";leftOutcome?:EvaluationVote;rightOutcome?:EvaluationVote}[];current?:EvaluationSide;candidate?:EvaluationSide};
export function comparisonResultText(report:EvaluationReport):string|undefined {
  const cases=report.cases;
  if(!cases.some(row=>row.verdict))return;
  const improved=cases.filter(row=>row.verdict==="gain").length;
  const regressed=cases.filter(row=>row.verdict==="loss").length;
  const uncertain=cases.filter(row=>row.verdict==="uncertain").length;
  const unchangedFailures=cases.filter(row=>row.leftOutcome==="fail"&&row.rightOutcome==="fail").length;
  const knownOutcomes=cases.every(row=>row.leftOutcome&&row.rightOutcome);
  const passed=cases.filter(row=>row.rightOutcome==="pass").length;
  return `${knownOutcomes?`${passed} of ${cases.length} passed · `:""}${improved} improved · ${regressed} regressed · ${uncertain} uncertain${knownOutcomes?` · ${unchangedFailures} still failing`:""}`;
}
export type EvaluationState = {sets:EvaluationSet[];comparisons:EvaluationComparison[];corrections:{skill:string;digest:string;text:string;createdAt:string}[];report?:EvaluationReport};
export type EvaluationRequest =
  | {mode:"read";draftId?:string;comparisonId?:string}
  | {mode:"freeze";permissionConfirmed:true;cases:EvaluationCase[]}
  | {mode:"run";draftId:string;revision:number;assistantRevision:number;setId:string;comparisonId:string}
  | {mode:"judge";comparisonId:string;reportRevision:number;judgements:EvaluationJudgement[]}
  | {mode:"decline";comparisonId:string;reportRevision:number}
  | {mode:"revoke";setId:string}
  | {mode:"correction";assistantRevision:number;text:string}
  | {mode:"replay";comparisonId:string;assistantRevision:number;requestId:string};

export async function skillEvaluation(assistantId:string, request:EvaluationRequest):Promise<EvaluationState> {
  const response=await fetch(ORG_API+"/skill-creator/evaluation",{
    method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"evaluate",assistantId,...request})
  });
  if(!response.ok)throw await decodeApiError(response);
  return response.json();
}
