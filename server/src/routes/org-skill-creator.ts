import { settingsContext } from "../core/creator-settings.js";
import { randomBytes } from "node:crypto";
import { getCookie,setCookie } from "hono/cookie";
import { CreatorAdminCoordinator, type AdminStatus } from "../core/creator-admin-coordinator.js";
import { completedOrganizationReply,type OrganizationReply } from "../core/creator-admin-contract.js";
import { creatorTeam } from "../core/creator-team-contract.js";
import { principalOperatorAccess } from "./org-principal.js";
import type { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import { chatWsEvents } from "../chat/chat-ws.js";
import { creatorChatRuntime, creatorTaskId, creatorWorkspace, creatorSummaryFile } from "../chat/creator-workspace.js";
import { chatOriginAllows } from "../chat/chat-registry.js";
import { upgradeRefusal } from "../chat/chat-checks.js";
import { answerOpenOf } from "../chat/chat-facts.js";
import { ChatRefusal } from "../chat/chat-types.js";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { creatorSummary } from "../core/creator-conversation-contract.js";
import { creatorPreparePhase, type PreparePhase } from "../core/creator-prepare-progress.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { orgWriteGuard } from "./org-write-guard.js";
import { creatorSetupRequest, creatorSetupReply } from "./org-creator-setup-contract.js";
import { UUID } from "./org-assistant-chat-contract.js";
import { evaluationRequest, evaluationReply } from "./org-creator-evaluation-contract.js";
import { parse, record, rev, sameSelection, view, type CreatorState } from "./org-skill-creator-contract.js";

export function registerSkillCreatorRoute(app: Hono, deps: SkillWriteRouteDeps, upgradeWebSocket?: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>) {
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: "body_too_large" }, 413) }));
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const admin=new CreatorAdminCoordinator(deps);
  const cookieName="lw_creator_approval";

  const args = ["skill", "creator"];
  const invoke = (creator: { action: string }, requireWorkspace = false, timeoutMs = 60_000, draftId?: string, maintenance = false, onStderrLine?: (line: string) => void) =>
    run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot, requiredCommandUsage: "skill creator --stdin",
      ...(requireWorkspace ? { requiredCreatorWorkspaceVersion: 1 } : {}), ...("comparisonId" in creator ? {requiredCreatorEvaluationVersion:1}:{}), ...(creator.action === "saveAndActivate" ? { requiredCreatorPrepareVersion: 1 } : {}), ...(draftId ? {requiredCreatorDraftsVersion:1} : {}), ...(maintenance ? {requiredCreatorMaintenanceVersion:1} : {}), timeoutMs, onStderrLine, input: { creator:{...creator,...(draftId ? {draftId} : {})} } });
  type Draft = CreatorState & { ready: boolean; workspace?: NonNullable<ReturnType<typeof creatorWorkspace>> };
  const projected = (raw: unknown): Draft | null => {
    const value = view(raw, { action: "read" });
    return value && "messages" in value ? value as Draft : null;
  };
  interface Slot { draftId?:string; busy:boolean; reviewing:boolean; sending:boolean; active?:Draft; preparePhase?: PreparePhase; organization?:boolean; lastReply?:OrganizationReply; replyAt?:number; operatorText?:string; replySetupRevision?:number; handled?:{turnId:string; status:AdminStatus}; unsubscribeReply?:()=>void }
  const slots = new Map<string,Slot>();
  function slotFor(id?:string):Slot | undefined {
    const key = id ?? "legacy";
    const previous = slots.get(key);
    if (previous) return previous;
    if (slots.size >= 64) return undefined;
    const slot:Slot = {draftId:id,busy:false,reviewing:false,sending:false};
    slots.set(key,slot);
    return slot;
  }
  const openId = (slot:Slot) => slot.active?.workspace ? creatorTaskId(slot.active.workspace) : undefined;
  const slotForTask = (id:string) => [...slots.values()].find(slot=>openId(slot)===id);
  const running = (slot:Slot) => {
    const rt = creatorChatRuntime();
    const id = openId(slot);
    return !!rt && !!id && answerOpenOf(rt.manager,id);
  };
  async function organizationSetup(draftId:string){
    const request={action:"setupRead" as const,draftId};
    const outcome=await run(deps.leadwrightCheckoutRoot,args,{leadsRoot:deps.leadsRoot,requiredCommandUsage:"skill creator --stdin",requiredCreatorDraftsVersion:1,requiredCreatorAdminVersion:1,input:{creator:request}});
    const value=outcome.kind==="ok"?creatorSetupReply(outcome.reply.creator,request) as {setupRevision:number;setup?:Record<string,unknown>|null}|null:null;
    return value?.setup?.purpose==="organization"?value:null;
  }
  if (upgradeWebSocket) {
    app.post("/api/org/skill-creator/chat", guard, async c => {
      const rt = creatorChatRuntime();
      if (!rt || !await chatOriginAllows(c)) return c.json({ error: "skill_creator_unavailable" }, 503);
      const raw: unknown = await c.req.json().catch(() => null);
      if (!record(raw) || !rev(raw.revision) || Object.keys(raw).some(k => !["revision", "base", "source", "resume", "reference", "librarySkill", "draftId", "assistantSetup", "maintenance", "organization"].includes(k)) ||
          (raw.resume !== undefined && raw.resume !== true)) return c.json({ error: "invalid_creator" }, 400);
      const { resume, draftId, assistantSetup, organization, ...selection } = raw;
      if (draftId !== undefined && (typeof draftId !== "string" || !UUID.test(draftId))) return c.json({error:"invalid_creator"},400);
      if (assistantSetup !== undefined && (assistantSetup !== true || !draftId)) return c.json({error:"invalid_creator"},400);
      if(organization!==undefined&&(organization!==true||!draftId||assistantSetup!==true))return c.json({error:"invalid_creator"},400);
      const slot = slotFor(draftId);
      if (!slot) return c.json({error:"creator_busy"},429);
      const invokeDraft = (request:{action:string}, workspace=true) => invoke(request,workspace,60_000,slot.draftId,raw.maintenance === true);
      const request = parse({ action: "workspace", ...selection });
      if (!request || request.action !== "workspace") return c.json({ error: "invalid_creator" }, 400);
      // A simultaneous first open can wait briefly for the same verified workspace.
      // The second request never starts another native preparation while the first owns the slot.
      if(organization===true&&slot.busy&&!slot.active){
        const deadline=Date.now()+10_000;
        while(slot.busy&&!slot.active&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100));
      }
      if (slot.busy) {
        const id = openId(slot);
        // Reattaching to the same bound session while a send or review is in progress starts nothing.
        if ((slot.reviewing || slot.sending || slot.organization&&organization===true) && id && slot.active?.workspace && slot.active.revision === request.revision &&
            slot.organization===!!organization && slot.active.source?.assistantId === request.source?.assistantId && !!slot.active.maintenance === !!request.maintenance &&
            (resume || sameSelection(slot.active, { base: request.base, source: request.source, maintenance:request.maintenance })) &&
            !upgradeRefusal(rt.deps, id))
          return c.json({ id, draft: { ...slot.active, reviewing:slot.reviewing, preparePhase:slot.preparePhase } }, 200, { "Cache-Control": "no-store" });
        return c.json({ error: "creator_busy" }, 429);
      }
      slot.busy = true;
      try {
        let team:ReturnType<typeof creatorTeam>|undefined;
        if(draftId){
          const setupRequest={action:"setupRead" as const,draftId};
          const setupOutcome=await run(deps.leadwrightCheckoutRoot,args,{leadsRoot:deps.leadsRoot,requiredCommandUsage:"skill creator --stdin",requiredCreatorDraftsVersion:1,...(organization?{requiredCreatorAdminVersion:1}:{}),input:{creator:setupRequest}});
          const setup=setupOutcome.kind==="ok"?creatorSetupReply(setupOutcome.reply.creator,setupRequest) as {setup?:Record<string,unknown>|null}|null:null;
          if(!setup||!!organization!==(setup.setup?.purpose==="organization"))return c.json({error:"creator_changed"},409);
          if(organization&&setup.setup?.team!==undefined){team=creatorTeam(setup.setup.team);if(!team)return c.json({error:"creator_changed"},409);}
        }
        const outcome = await invokeDraft({ action: "read" }, true);
        let draft = outcome.kind === "ok" ? projected(outcome.reply.creator) : null;
        if (!draft) return c.json({ error: raw.maintenance ? "creator_maintenance_unsupported" : "skill_creator_unavailable" }, 503);
        if (draft.revision !== request.revision) return c.json({ error: "creator_changed" }, 409);
        const exists = !!(draft.workspace || draft.messages.length || draft.folder || draft.base || draft.source);
        if (exists && (!!draft.maintenance !== !!request.maintenance || draft.source?.assistantId !== request.source?.assistantId ||
            (!resume && !sameSelection(draft, { base: request.base, source: request.source, maintenance:request.maintenance }))))
          return c.json({ error: "creator_changed" }, 409);
        if (draft.folder) return c.json({ error: "creator_changed" }, 409);
        const preparedRequest = exists ? { action: "workspace" as const, revision: request.revision } : request;
        const prepared = await invokeDraft({...preparedRequest,...(assistantSetup && !exists ? {assistantSetup:true} : {})}, true);
        const result = answerCliOutcome(c, prepared, args, reply => view(reply.creator, preparedRequest), { checkId: false, write: true, tag: "org-skill-creator", privateInput: true });
        if (!result.ok) return result.response;
        const verified = projected(result.value);
        if (draft.workspace && verified?.workspace?.id !== draft.workspace.id) return c.json({ error: "creator_changed" }, 409);
        draft = verified;
        if (!draft?.workspace) return c.json({ error: "skill_creator_unavailable" }, 503);
        const id = creatorTaskId(draft.workspace);
        const previous = openId(slot);
        if (previous && previous !== id) {
          rt.manager.endTask(previous, "task_closed");
          if (rt.manager.isLive(previous)) return c.json({ error: "creator_busy" }, 429);
          rt.tasks.forget(previous);
        }
        if (!rt.tasks.bind(draft.workspace,!!organization,team??undefined)) return c.json({ error: "creator_workspace_unavailable" }, 409);
        slot.active = draft;
        slot.organization=!!organization;
        const refusal = upgradeRefusal(rt.deps, id);
        if (refusal) return c.json({ error: refusal.code, detail: refusal.message, directory: draft.workspace.directory }, 403);
        return c.json({ id, draft }, 200, { "Cache-Control": "no-store" });
      } finally { slot.busy = false; }
    });
    app.get("/api/org/skill-creator/chat/:id/ws", hostAllowlist(deps.honoHost), deps.operatorGuard,
      async (c, next) => {
        const rt = creatorChatRuntime();
        if (!rt || !await chatOriginAllows(c) || !slotForTask(c.req.param("id")) || upgradeRefusal(rt.deps, c.req.param("id")))
          return c.json({ error: "task_not_found" }, 404);
        await next();
      }, upgradeWebSocket(c => {
        const rt = creatorChatRuntime();
        const id = c.req.param("id") ?? "";
        const slot = slotForTask(id);
        if (!rt || !slot || upgradeRefusal(rt.deps, id)) throw new Error("creator_workspace_unavailable");
        return chatWsEvents({
          attachWhenReady: rt.manager.attachWhenReady.bind(rt.manager),
          async handle(taskId, frame, session, reply) {
            if (taskId !== openId(slot)) return new ChatRefusal("task_not_found");
            const refusal = upgradeRefusal(rt.deps, taskId);
            if (refusal) {
              rt.manager.endTask(taskId, "task_closed");
              return refusal;
            }
            if(slot.organization&&(frame.type==="permission"||frame.type==="answer"||frame.type==="plan"||frame.type==="set_mode"||frame.type==="take_back"))return new ChatRefusal("invalid_frame","Organization conversations only use read-only discussion and explicit change cards.");
            if (frame.type !== "send") return rt.manager.handle(taskId, frame, session, reply);
            if(slot.organization&&(running(slot)||frame.images?.length))return new ChatRefusal("invalid_frame","Wait for the current answer before sending another message.");
            if (slot.busy) return new ChatRefusal("invalid_frame", "A skill review is in progress.");
            if (!slot.active?.workspace || slot.active.folder) return new ChatRefusal("invalid_frame", "This skill has already been saved.");
            slot.busy = true;
            slot.sending = true;
            if(slot.organization){
              slot.lastReply=undefined; slot.replyAt=undefined; slot.handled=undefined; slot.operatorText=frame.text;
              slot.unsubscribeReply?.();
              slot.unsubscribeReply=session.subscribe(event=>{
                if(event.type!=="turn_end")return;
                slot.lastReply=event.ok?completedOrganizationReply(session)??undefined:undefined; slot.replyAt=Date.now();
                slot.unsubscribeReply?.();slot.unsubscribeReply=undefined;
              });
            }
            try {
              if(slot.organization){
                const [setup,catalogue]=await Promise.all([slot.draftId?organizationSetup(slot.draftId):Promise.resolve(null),settingsContext(deps).catch(()=>undefined)]);
                if(!setup)return new ChatRefusal("invalid_frame","The organization plan could not be verified. Reopen the conversation and try again.");
                slot.replySetupRevision=setup.setupRevision;
                rt.tasks.updateTeam(taskId,creatorTeam(setup.setup?.team)??undefined);
                rt.tasks.updateSettings(taskId,catalogue);
              }
              if (slot.active.ready) {
                const request = { action: "invalidate", revision: slot.active.revision, workspaceId: slot.active.workspace.id };
                const result = await invoke(request, true, 60_000, slot.draftId);
                const draft = result.kind === "ok" ? projected(result.reply.creator) : null;
                if (!draft || draft.ready || draft.workspace?.id !== slot.active.workspace.id)
                  return new ChatRefusal("invalid_frame", "The reviewed skill changed. Check the saved conversation and choose Prepare skill again before saving.");
                slot.active = draft;
              }
              return await rt.manager.handle(taskId, frame, session, reply);
            } finally { slot.busy = false; slot.sending = false; }
          },
        }, id);
      }));
    app.post("/api/org/skill-creator/chat/:id/summary", guard, async c => {
      const rt = creatorChatRuntime();
      const id = c.req.param("id");
      const task = rt?.tasks.get(id);
      const slot = slotForTask(id);
      if (!task || !slot || !rt || upgradeRefusal(rt.deps, id) || !await chatOriginAllows(c)) return c.json({ error: "task_not_found" }, 404);
      if(slot.organization){
        let browser=getCookie(c,cookieName);
        if(!browser||! /^[A-Za-z0-9_-]{32}$/.test(browser)){browser=randomBytes(24).toString("base64url");setCookie(c,cookieName,browser,{httpOnly:true,sameSite:"Strict",path:"/api/org/skill-creator/chat",secure:new URL(c.req.url).protocol==="https:"});}
        const reply=running(slot)?undefined:slot.lastReply;
        const summary={intent:"",capabilities:[],openQuestions:[],...(reply?.team?{team:reply.team}:{})};
        let action;
        if(reply?.suggestion){
          if(slot.handled?.turnId===reply.turnId)action=slot.handled.status;
          else if(reply.suggestion.kind==="sharedDocument"&&principalOperatorAccess(deps))action={status:"unavailable",message:"Shared document access could not be verified."};
          else action=await admin.preview(browser,id,reply.turnId,reply.suggestion,slot.replyAt??0,slot.operatorText??"");
        }
        return c.json({summary,revision:slot.active?.revision,organizationAction:action},200,{"Cache-Control":"no-store"});
      }
      return c.json({ summary: creatorSummary(creatorSummaryFile(task.cwd, slot.active?.maintenance ? 256 * 1024 : 32768)) ?? null, revision: slot?.active?.revision, reviewing:slot?.reviewing ?? false, preparePhase:slot.preparePhase }, 200, { "Cache-Control": "no-store" });
    });
    app.post("/api/org/skill-creator/chat/:id/approval",guard,async c=>{
      const id=c.req.param("id");const rt=creatorChatRuntime();const slot=slotForTask(id);
      const browser=getCookie(c,cookieName);
      const raw:unknown=await c.req.json().catch(()=>null);
      if(!rt||!slot?.organization||!browser||c.req.header("sec-fetch-site")!=="same-origin"||!await chatOriginAllows(c)||upgradeRefusal(rt.deps,id)||!record(raw)||Object.keys(raw).length!==2||typeof raw.cardId!=="string"||(raw.decision!=="approve"&&raw.decision!=="decline"))return c.json({error:"invalid_creator_approval"},403);
      const reply=slot.lastReply;
      if(!reply?.suggestion||running(slot)||slot.busy||slot.handled?.turnId===reply.turnId||!admin.ownsPending(browser,id,reply.turnId,raw.cardId))return c.json({error:"creator_changed"},409);
      slot.busy=true;
      try{const setup=slot.draftId&&await organizationSetup(slot.draftId); if(!setup||setup.setupRevision!==slot.replySetupRevision){const status:AdminStatus={status:"stale",message:"The organization plan changed. Ask again for a fresh preview."}; slot.handled={turnId:reply.turnId,status}; return c.json(status,200,{"Cache-Control":"no-store"});} const status=await admin.decide(browser,id,reply.turnId,raw.cardId,raw.decision==="approve",()=>slot.lastReply===reply&&!running(slot),reply.suggestion.kind!=="sharedDocument"||principalOperatorAccess(deps)===null); slot.handled={turnId:reply.turnId,status}; return c.json(status,200,{"Cache-Control":"no-store"});}
      finally{slot.busy=false;}
    });
  }
  app.post("/api/org/skill-creator/evaluation", guard, async c => {
    const request=evaluationRequest(await c.req.json().catch(()=>null));
    if(!request)return c.json({error:"invalid_creator_evaluation"},400);
    const slot=request.mode==="run"?slotFor(request.draftId):undefined;
    if(request.mode==="run"&&(!slot||slot.busy||running(slot)))return c.json({error:"creator_busy"},429);
    if(slot)slot.busy=true;
    try {
      const outcome=await run(deps.leadwrightCheckoutRoot,args,{leadsRoot:deps.leadsRoot,
        requiredCommandUsage:"skill creator --stdin",requiredCreatorEvaluationVersion:1,
        timeoutMs:request.mode==="run"||request.mode==="replay"?265_000:60_000,input:{creator:request}});
      if(outcome.kind==="transport_failed"&&outcome.code==="command_unsupported")return c.json({error:"creator_evaluation_unsupported"},503);
      const response=answerCliOutcome(c,outcome,args,reply=>evaluationReply(reply.creator,request),
        {checkId:false,privateInput:true,write:request.mode!=="read",tag:"org-creator-evaluation"});
      return response.ok?c.json(response.value,200,{"Cache-Control":"no-store"}):response.response;
    } finally {if(slot)slot.busy=false;}
  });

  app.post("/api/org/skill-creator", guard, async c => {
    const raw: unknown = await c.req.json().catch(()=>null);
    if (!record(raw)) return c.json({error:"invalid_creator"},400);
    const {draftId,...selection} = raw;
    if (draftId!==undefined && (typeof draftId!=="string" || !UUID.test(draftId))) return c.json({error:"invalid_creator"},400);
    const setup = creatorSetupRequest(selection,draftId);
    if (setup) {
      const editingSlot=(setup.action==="teamLink"||setup.action==="setupSave")?slots.get(setup.draftId):undefined;
      if(editingSlot?.busy)return c.json({error:"creator_busy"},429);
      if(editingSlot)editingSlot.busy=true;
      try {
      const outcome = await run(deps.leadwrightCheckoutRoot,args,{leadsRoot:deps.leadsRoot,requiredCommandUsage:"skill creator --stdin",requiredCreatorDraftsVersion:1,...(setup.action==="teamLink"||setup.action==="teamStatus"||setup.action==="setupSave"&&setup.setup.purpose==="organization"?{requiredCreatorAdminVersion:1}:{}),...(setup.action==="setupSave"&&Object.hasOwn(setup.setup,"suggestions")?{requiredCreatorSuggestionsVersion:1}:{}),input:{creator:setup}});
      if (setup.action==="listDrafts" && outcome.kind==="transport_failed" && outcome.code==="command_unsupported") return c.json({error:"creator_drafts_unsupported"},503);
      const response = answerCliOutcome(c,outcome,args,reply=>creatorSetupReply(reply.creator,setup),{checkId:false,privateInput:true,write:setup.action==="teamLink"||setup.action==="setupSave",tag:"org-creator-setup"});
      if(response.ok&&(setup.action==="setupRead"||setup.action==="teamLink"||setup.action==="setupSave")){
        const slot=slots.get(setup.draftId);const value=response.value as {setup?:Record<string,unknown>|null};
        const id=slot&&openId(slot);if(id&&slot?.organization&&value.setup?.purpose==="organization")creatorChatRuntime()?.tasks.updateTeam(id,creatorTeam(value.setup.team)??undefined);
      }
      return response.ok ? c.json(response.value,200,{"Cache-Control":"no-store"}) : response.response;
      } finally { if(editingSlot)editingSlot.busy=false; }
    }
    const slot = slotFor(draftId);
    if (!slot) return c.json({error:"creator_busy"},429);
    const request = parse(selection);
    if (!request || request.action === "workspace" || request.action === "invalidate" || request.action === "turn") return c.json({ error: "invalid_creator" }, 400);
    const readOnly = ["read", "inspect", "library", "documents", "activity"].includes(request.action);
    if (request.action === "read" && slot.reviewing && slot.active) {
      return c.json({ ...slot.active, reviewing: true, preparePhase: slot.preparePhase }, 200, { "Cache-Control": "no-store" });
    }
    if(slot.organization&&!readOnly)return c.json({error:"invalid_creator"},400);
    if (!readOnly && (slot.busy || running(slot))) return c.json({ error: "creator_busy" }, 429);
    if (!readOnly) { slot.busy = true; slot.reviewing = request.action === "import"; slot.preparePhase = undefined; }
    try {
      const rt = creatorChatRuntime();
      const id = openId(slot);
      if ((request.action === "import" || request.action === "attach" || request.action === "maintenance-select") && (!id || !slot.active?.workspace || slot.active.workspace.id !== request.workspaceId || !rt?.tasks.get(id)))
        return c.json({ error: "creator_changed" }, 409);
      if (request.action === "discard" && id && rt) {
        rt.manager.endTask(id, "task_closed");
        const deadline = Date.now() + 10_000;
        while (rt.manager.isLive(id) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
        if (rt.manager.isLive(id)) return c.json({ error: "creator_busy" }, 429);
      }
      const outcome = await invoke(request, request.action === "import" || request.action === "attach" || request.action === "maintenance-select", request.action === "import" ? 405_000 :
        request.action === "reference" ? 150_000 : ["activate", "restore", "previous", "saveAndActivate"].includes(request.action) ? 255_000 : 60_000, slot.draftId, request.action === "maintenance-select" || !!slot.active?.maintenance,
        request.action === "import" ? line => { const phase = creatorPreparePhase(line); if (phase) slot.preparePhase = phase; } : undefined);
      if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported") return c.json({ error: "skill_creator_unavailable" }, 503);
      const result = answerCliOutcome(c, outcome, args, reply => view(reply.creator, request),
        { checkId: false, write: !readOnly, tag: "org-skill-creator", privateInput: true });
      if (!result.ok) return result.response;
      if (request.action === "discard") {
        if (id) rt?.tasks.forget(id);
        slot.active = undefined;
      } else if (request.action !== "read" || !slot.busy) {
        const draft = projected(result.value);
        if (draft?.workspace && draft.workspace.id === slot.active?.workspace?.id) slot.active = draft;
      }
      return c.json(result.value, 200, { "Cache-Control": "no-store" });
    } finally { if (!readOnly) { slot.busy = false; slot.reviewing = false; slot.preparePhase = undefined; } }
  });
}
