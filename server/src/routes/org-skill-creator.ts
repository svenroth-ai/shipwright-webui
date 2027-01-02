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

  const args = ["skill", "creator"];
  const invoke = (creator: { action: string }, requireWorkspace = false, timeoutMs = 60_000, draftId?: string, maintenance = false, onStderrLine?: (line: string) => void) =>
    run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot, requiredCommandUsage: "skill creator --stdin",
      ...(requireWorkspace ? { requiredCreatorWorkspaceVersion: 1 } : {}), ...("comparisonId" in creator ? {requiredCreatorEvaluationVersion:1}:{}), ...(creator.action === "saveAndActivate" ? { requiredCreatorPrepareVersion: 1 } : {}), ...(draftId ? {requiredCreatorDraftsVersion:1} : {}), ...(maintenance ? {requiredCreatorMaintenanceVersion:1} : {}), timeoutMs, onStderrLine, input: { creator:{...creator,...(draftId ? {draftId} : {})} } });
  type Draft = CreatorState & { ready: boolean; workspace?: NonNullable<ReturnType<typeof creatorWorkspace>> };
  const projected = (raw: unknown): Draft | null => {
    const value = view(raw, { action: "read" });
    return value && "messages" in value ? value as Draft : null;
  };
  interface Slot { draftId?:string; busy:boolean; reviewing:boolean; sending:boolean; active?:Draft; preparePhase?: PreparePhase }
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
  if (upgradeWebSocket) {
    app.post("/api/org/skill-creator/chat", guard, async c => {
      const rt = creatorChatRuntime();
      if (!rt || !await chatOriginAllows(c)) return c.json({ error: "skill_creator_unavailable" }, 503);
      const raw: unknown = await c.req.json().catch(() => null);
      if (!record(raw) || !rev(raw.revision) || Object.keys(raw).some(k => !["revision", "base", "source", "resume", "reference", "librarySkill", "draftId", "assistantSetup", "maintenance"].includes(k)) ||
          (raw.resume !== undefined && raw.resume !== true)) return c.json({ error: "invalid_creator" }, 400);
      const { resume, draftId, assistantSetup, ...selection } = raw;
      if (draftId !== undefined && (typeof draftId !== "string" || !UUID.test(draftId))) return c.json({error:"invalid_creator"},400);
      if (assistantSetup !== undefined && (assistantSetup !== true || !draftId)) return c.json({error:"invalid_creator"},400);
      const slot = slotFor(draftId);
      if (!slot) return c.json({error:"creator_busy"},429);
      const invokeDraft = (request:{action:string}, workspace=true) => invoke(request,workspace,60_000,slot.draftId,raw.maintenance === true);
      const request = parse({ action: "workspace", ...selection });
      if (!request || request.action !== "workspace") return c.json({ error: "invalid_creator" }, 400);
      if (slot.busy) {
        const id = openId(slot);
        // Reattaching to the same bound session while a send or review is in progress starts nothing.
        if ((slot.reviewing || slot.sending) && id && slot.active?.workspace && slot.active.revision === request.revision &&
            slot.active.source?.assistantId === request.source?.assistantId && !!slot.active.maintenance === !!request.maintenance &&
            (resume || sameSelection(slot.active, { base: request.base, source: request.source, maintenance:request.maintenance })) &&
            !upgradeRefusal(rt.deps, id))
          return c.json({ id, draft: { ...slot.active, reviewing:slot.reviewing, preparePhase:slot.preparePhase } }, 200, { "Cache-Control": "no-store" });
        return c.json({ error: "creator_busy" }, 429);
      }
      slot.busy = true;
      try {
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
        if (!rt.tasks.bind(draft.workspace)) return c.json({ error: "creator_workspace_unavailable" }, 409);
        slot.active = draft;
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
            if (frame.type !== "send") return rt.manager.handle(taskId, frame, session, reply);
            if (slot.busy) return new ChatRefusal("invalid_frame", "A skill review is in progress.");
            if (!slot.active?.workspace || slot.active.folder) return new ChatRefusal("invalid_frame", "This skill has already been saved.");
            slot.busy = true;
            slot.sending = true;
            try {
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
      return c.json({ summary: creatorSummary(creatorSummaryFile(task.cwd, slot.active?.maintenance ? 256 * 1024 : 32768)) ?? null, revision: slot?.active?.revision, reviewing:slot?.reviewing ?? false, preparePhase:slot.preparePhase }, 200, { "Cache-Control": "no-store" });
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
      const outcome = await run(deps.leadwrightCheckoutRoot,args,{leadsRoot:deps.leadsRoot,requiredCommandUsage:"skill creator --stdin",requiredCreatorDraftsVersion:1,...(setup.action==="setupSave"&&Object.hasOwn(setup.setup,"suggestions")?{requiredCreatorSuggestionsVersion:1}:{}),input:{creator:setup}});
      if (setup.action==="listDrafts" && outcome.kind==="transport_failed" && outcome.code==="command_unsupported") return c.json({error:"creator_drafts_unsupported"},503);
      const response = answerCliOutcome(c,outcome,args,reply=>creatorSetupReply(reply.creator,setup),{checkId:false,privateInput:true,write:setup.action==="setupSave",tag:"org-creator-setup"});
      return response.ok ? c.json(response.value,200,{"Cache-Control":"no-store"}) : response.response;
    }
    const slot = slotFor(draftId);
    if (!slot) return c.json({error:"creator_busy"},429);
    const request = parse(selection);
    if (!request || request.action === "workspace" || request.action === "invalidate" || request.action === "turn") return c.json({ error: "invalid_creator" }, 400);
    const readOnly = ["read", "inspect", "library", "documents", "activity"].includes(request.action);
    if (request.action === "read" && slot.reviewing && slot.active) {
      return c.json({ ...slot.active, reviewing: true, preparePhase: slot.preparePhase }, 200, { "Cache-Control": "no-store" });
    }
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
