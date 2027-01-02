import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { readLeadwrightState } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";

/** New proactive assignment is an explicit operator-only Board operation. */
export function assignmentGuard(guard?:MiddlewareHandler):MiddlewareHandler {
  return async(c,next)=>{
    const body=await c.req.json().catch(()=>({}));
    if(body?.assignAssistant!==true)return next();
    if(!guard)return c.json({error:"operator_route_refused"},403);
    return guard(c,next);
  };
}
export function assignmentTarget(leadsRoot:string|undefined,domain:string|undefined):boolean {
  if(!leadsRoot||!domain)return false;
  const read=readLeadwrightState(leadsRoot);
  return read.ok&&Object.hasOwn(read.state.assistants??{},domain)&&read.state.assistants?.[domain]?.status!=="archived";
}
export function assignableDraft(task:ExternalTask):boolean {
  return task.state==="draft"&&task.runtime!=="codex"&&!task.launchedAt&&!task.claimToken&&!task.claimedBy&&!task.assistantSession&&!task.leadTaskKind;
}
export const newAssignmentId=()=>randomUUID();
