import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import { orgWriteGuard } from "./org-write-guard.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { learningReviewRequest, learningReviewReply } from "./org-learning-review-contract.js";

export function registerLearningReviewRoute(app:Hono,deps:SkillWriteRouteDeps) {
  const guard=every(hostAllowlist(deps.honoHost),deps.operatorGuard,orgWriteGuard,
    bodyLimit({maxSize:512*1024,onError:c=>c.json({error:"body_too_large"},413)}));
  const run=deps.runOperatorCli??runLeadwrightOperatorCli;
  app.post("/api/org/assistant-chats/review",guard,async c=>{
    const request=learningReviewRequest(await c.req.json().catch(()=>null));
    if(!request||!LEAD_ID_RE.test(request.assistantId))return c.json({error:"invalid_learning_review"},400);
    const args=["assistant","chat"];
    const outcome=await run(deps.leadwrightCheckoutRoot,args,{leadsRoot:deps.leadsRoot,requiredCommandUsage:"assistant chat --stdin",
      requiredLearningReviewVersion:1,input:{chat:request}});
    if(outcome.kind==="transport_failed"&&outcome.code==="command_unsupported")return c.json({error:"learning_review_unsupported"},503);
    const result=answerCliOutcome(c,outcome,args,reply=>learningReviewReply(reply.chat),{
      checkId:false,privateInput:true,write:request.action==="reviewSave",tag:"org-learning-review"});
    return result.ok?c.json(result.value,200,{"Cache-Control":"no-store"}):result.response;
  });
}
