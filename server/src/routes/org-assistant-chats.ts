import type { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";
import { assistantConversationRuntime, conversationKey } from "../chat/assistant-conversation.js";
import { ChatRefusal } from "../chat/chat-types.js";
import { chatWsEvents } from "../chat/chat-ws.js";
import path from "node:path";
import { PASTES_DIR, PASTED_IMAGE_NAME } from "../terminal/image-paste.js";
import { serveImageFile } from "../chat/chat-image-serve.js";
import { imageReadVerdict } from "../chat/chat-image-route.js";
import { pasteImage } from "../chat/routes.js";
import { chatOriginAllows } from "../chat/chat-registry.js";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { registerLearningReviewRoute } from "./org-learning-review.js";
import { orgWriteGuard } from "./org-write-guard.js";
import { assistantDefaults } from "../chat/chat-defaults.js";
import { assistantOptionsReply, parseBrowserRequest, viewReply, UUID, type ConversationScope } from "./org-assistant-chat-contract.js";

const PREFIX = "/api/org/assistant-chats";
function requireOlder(raw:object):raw is {before:number;token:string} {
  return Object.keys(raw).length===2&&"before" in raw&&typeof raw.before==="number"&&Number.isSafeInteger(raw.before)&&raw.before>0&&"token" in raw&&typeof raw.token==="string"&&/^[a-f0-9]{64}$/.test(raw.token);
}
function selected(assistantId: string | undefined, contextId?: string, rawRevision?: string): ConversationScope | null {
  if (!assistantId || !LEAD_ID_RE.test(assistantId)) return null;
  if (contextId === undefined && rawRevision === undefined) return {assistantId};
  if (!contextId || !UUID.test(contextId) || rawRevision === undefined || !/^\d+$/.test(rawRevision)) return null;
  const contextRevision = Number(rawRevision);
  return Number.isSafeInteger(contextRevision) ? {assistantId,contextId,contextRevision} : null;
}
export function registerAssistantChatRoutes(app: Hono, deps: SkillWriteRouteDeps, upgradeWebSocket?: UpgradeWebSocket<WebSocket,{onError:(err:unknown)=>void}>) {
  registerLearningReviewRoute(app,deps);
  const guard = every(hostAllowlist(deps.honoHost),deps.operatorGuard,orgWriteGuard,bodyLimit({maxSize:64*1024,onError:c=>c.json({error:"body_too_large"},413)}));
  const contextGuard = every(hostAllowlist(deps.honoHost),deps.operatorGuard,orgWriteGuard,bodyLimit({maxSize:384*1024,onError:c=>c.json({error:"body_too_large"},413)}));
  app.get(PREFIX+"/options/:assistantId",hostAllowlist(deps.honoHost),deps.operatorGuard,async c=>{
    c.header("Cache-Control","no-store");
    const runtime = assistantConversationRuntime();
    const assistantId=c.req.param("assistantId");
    if (!assistantId || !LEAD_ID_RE.test(assistantId)) return c.json({error:"invalid_assistant_chat"},400);
    const result=await runtime?.conversations.invoke({action:"options",assistantId});
    if (result?.kind==="transport_failed" && result.missingFeature==="assistantChatOptions")
      return c.json({error:"assistant_chat_options_unsupported"},503);
    const options=result?.kind==="ok" ? assistantOptionsReply(result.reply.chat) : null;
    const prefs=await runtime?.conversations.defaults();
    return options ? c.json(prefs ? assistantDefaults(options,prefs) : options) : c.json({error:"assistant_options_unavailable"},503);
  });
  app.post(PREFIX,contextGuard,async c => {
    const runtime = assistantConversationRuntime();
    if (!runtime) return c.json({error:"assistant_chat_unavailable"},503);
    const raw: unknown = await c.req.json().catch(()=>null);
    const request = parseBrowserRequest(raw);
    if (request?.action !== "contextSave" && Buffer.byteLength(JSON.stringify(raw),"utf8") > 64*1024) return c.json({error:"body_too_large"},413);
    if (!request) return c.json({error:"invalid_assistant_chat"},400);
    if(request.action==="refresh" || (request.action==="archive" && request.archived)) {
      const key = conversationKey(request.conversationId);
      if(runtime.manager.isLive(key)) {
        if(runtime.manager.sessionOf(key)?.meta().status!=="idle") return c.json({error:"chat_turn_running"},409);
        runtime.manager.endTask(key,"stopped");
        const deadline=Date.now()+5000;
        while(runtime.manager.isLive(key) && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,50));
        if(runtime.manager.isLive(key))return c.json({error:"chat_recovery_unavailable"},409);
      }
    }
    const outcome = await runtime.conversations.invoke(request);
    if (outcome.kind==="ok" && (request.action==="rename" || request.action==="archive" || request.action==="refresh"))
      runtime.conversations.invalidateRevision(request.conversationId);
    const result = answerCliOutcome(c,outcome,["assistant","chat"],reply=>viewReply(reply.chat,request),{checkId:false,privateInput:true,write:request.action!=="list"&&request.action!=="read"&&request.action!=="board"&&request.action!=="preview",tag:"org-assistant-chat"});
    return result.ok ? c.json(result.value,200,{"Cache-Control":"no-store"}) : result.response;
  });
  app.post(PREFIX+"/:id/older",guard,async c=>{
    const runtime=assistantConversationRuntime(),id=c.req.param("id")??"";
    const raw:unknown=await c.req.json().catch(()=>null);
    if(!runtime||!UUID.test(id)||!raw||typeof raw!=="object"||!requireOlder(raw))return c.json({error:"invalid_assistant_chat"},400);
    try { const result=await runtime.conversations.older(id,raw.before,raw.token); return result?c.json(result,200,{"Cache-Control":"no-store"}):c.json({error:"history_changed"},409); }
    catch { return c.json({error:"history_unavailable"},503); }
  });
  app.post(PREFIX+"/:id/recover",guard,async c=> {
    const runtime = assistantConversationRuntime();
    const id = c.req.param("id") ?? "";
    const raw:unknown = await c.req.json().catch(()=>null);
    if (!runtime || !UUID.test(id) || !raw || typeof raw!=="object" || Object.keys(raw).length!==1 || !("revision" in raw) || typeof raw.revision!=="number" || !Number.isSafeInteger(raw.revision) || raw.revision<0) return c.json({error:"invalid_assistant_chat"},400);
    try {
      const conversation = await runtime.conversations.recover(id,raw.revision);
      return conversation ? c.json({conversation}) : c.json({error:"chat_recovery_unavailable"},409);
    } catch { return c.json({error:"chat_recovery_unavailable"},409); }
  });
  app.post(PREFIX+"/:id/paste-image",hostAllowlist(deps.honoHost),deps.operatorGuard,async c=>{
    if (!await chatOriginAllows(c)) return c.json({error:"origin_refused"},403);
    const chats=assistantConversationRuntime()?.conversations;
    const key=conversationKey(c.req.param("id") ?? "");
    const root=chats?.imageRoot(key,true);
    return chats && root ? pasteImage(c,root,20,undefined,chats.retainedImages(key)) : c.json({error:"conversation_unavailable"},404);
  });
  app.get(PREFIX+"/:id/image/:name",hostAllowlist(deps.honoHost),deps.operatorGuard,async c=>{
    const refusal=imageReadVerdict(c);
    if(refusal) return refusal;
    const name=c.req.param("name") ?? "";
    const root=assistantConversationRuntime()?.conversations.imageRoot(conversationKey(c.req.param("id") ?? ""));
    if(!root || !PASTED_IMAGE_NAME.test(name)) return c.body(null,404);
    return await serveImageFile(c,path.join(root,PASTES_DIR),name) ?? c.body(null,404);
  });
  if (!upgradeWebSocket) return;
  app.get(PREFIX+"/:id/ws",hostAllowlist(deps.honoHost),deps.operatorGuard,async(c,next)=> {
    const runtime = assistantConversationRuntime();
    const id = c.req.param("id") ?? "";
    const scope = selected(c.req.query("assistantId"),c.req.query("contextId"),c.req.query("contextRevision"));
    if (!runtime || !await chatOriginAllows(c)) return c.json({error:"origin_refused"},403);
    if (!UUID.test(id) || !scope) return c.json({error:"invalid_frame",detail:"Invalid conversation identity."},400);
    let key: string;
    try { key = await runtime.conversations.bind(id,scope); }
    catch { return c.json({error:"session_ended",detail:"Could not verify the conversation. Check the saved chat and try again."},409); }
    const token = runtime.conversations.token(key);
    return upgradeWebSocket(async () => chatWsEvents({
      attachWhenReady:runtime.manager.attachWhenReady.bind(runtime.manager),
      handle:(taskId,frame,session,reply)=> {
        if(!token || runtime.conversations.token(key)!==token) return Promise.resolve(new ChatRefusal("session_ended","Conversation guidance changed. Reconnect to continue."));
        return runtime.manager.handle(taskId,frame,session,reply);
      },
    },key))(c,next);
  });
}
