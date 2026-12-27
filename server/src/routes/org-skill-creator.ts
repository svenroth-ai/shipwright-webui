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
import { isAbsolute, win32 } from "node:path";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { creatorLibrarySelection, creatorPendingAction, creatorSummary } from "../core/creator-conversation-contract.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { orgWriteGuard } from "./org-write-guard.js";

function record(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
const text = (v: unknown): v is string => typeof v === "string" && v.length <= 32768;
const list = (v: unknown) => Array.isArray(v) && v.every(text);
const rev = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function sourceOf(raw: unknown) {
  if (!record(raw) || Object.keys(raw).length !== 2 || typeof raw.assistantId !== "string" ||
      !/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.assistantId) || !Array.isArray(raw.learnings) ||
      raw.learnings.length > 4096) return null;
  const learnings = [];
  for (const item of raw.learnings) {
    if (!record(item) || Object.keys(item).length !== 2 || !rev(item.line) || item.line === 0 ||
        typeof item.hash !== "string" || !/^[a-f0-9]{16}$/.test(item.hash)) return null;
    learnings.push({ line: item.line, hash: item.hash });
  }
  return new Set(learnings.map((item) => item.line)).size === learnings.length ? { assistantId: raw.assistantId, learnings } : null;
}

type CreatorSelection = { base?: string; source?: NonNullable<ReturnType<typeof sourceOf>> };
function sameSelection(left: CreatorSelection, right: CreatorSelection): boolean {
  return left.base === right.base && left.source?.assistantId === right.source?.assistantId &&
    (left.source?.learnings.length ?? 0) === (right.source?.learnings.length ?? 0) &&
    (left.source?.learnings ?? []).every(ref => right.source?.learnings.some(row => row.line === ref.line && row.hash === ref.hash));
}
type CreatorState = CreatorSelection & { revision: number; messages: { role: "user" | "assistant"; text: string }[]; folder?: string };

function parse(raw: unknown) {
  if (!record(raw)) return null;
  const { action, revision, base, message, source, assistantRevision } = raw;
  const n = Object.keys(raw).length;
  if (action === "previous" && text(raw.assistantId) && /^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.assistantId) &&
      text(raw.skill) && /^[a-z][a-z0-9-]{0,47}$/.test(raw.skill) && rev(assistantRevision) &&
      (raw.restore === true ? n === 5 : raw.restore === undefined && n === 4)) {
    return { action, assistantId: raw.assistantId, skill: raw.skill, assistantRevision, ...(raw.restore ? { restore: true } : {}) } as const;
  }
  if (action === "read" && n === 1) return { action } as const;
  if (action === "inspect" && n === 2) {
    const selected = sourceOf(source);
    return selected ? { action, source: selected, revision: undefined } as const : null;
  }
  if ((action === "documents" || action === "library") && n === 1) return { action } as const;
  if (action === "grantDocument" && n === 3 && raw.confirm === true && text(raw.target) && raw.target.length <= 1024 &&
      (isAbsolute(raw.target) || win32.isAbsolute(raw.target)) && /\.md$/i.test(raw.target))
    return { action, target: raw.target, confirm:true } as const;
  if (!rev(revision)) return null;
  if (action === "workspace") {
    const selected = source === undefined ? undefined : sourceOf(source);
    const library = raw.librarySkill === undefined ? undefined : creatorLibrarySelection(raw.librarySkill);
    if (selected === null || (selected && !selected.learnings.length && !base) || library === null ||
      (base !== undefined && (!text(base) || !base.trim() || base.length > 1024)) ||
      (raw.reference !== undefined && (!text(raw.reference) || !/^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(raw.reference))) ||
      n !== 2 + [base, selected, library, raw.reference].filter(v => v !== undefined).length) return null;
    return { action, revision, ...(base !== undefined ? { base } : {}), ...(selected ? { source: selected } : {}),
      ...(library ? { librarySkill: library } : {}), ...(raw.reference ? { reference: raw.reference } : {}) } as const;
  }
  if (action === "attach" && n === 4 && typeof raw.workspaceId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw.workspaceId)) {
    const librarySkill = raw.librarySkill === undefined ? undefined : creatorLibrarySelection(raw.librarySkill);
    if (librarySkill && raw.reference === undefined) return { action, revision, workspaceId: raw.workspaceId, librarySkill } as const;
    if (raw.librarySkill === undefined && text(raw.reference) && /^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(raw.reference))
      return { action, revision, workspaceId: raw.workspaceId, reference: raw.reference } as const;
    return null;
  }
  if ((action === "import" || action === "invalidate") && n === 3 && typeof raw.workspaceId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw.workspaceId))
    return { action, revision, workspaceId: raw.workspaceId } as const;
  if (action === "activity" && n === 2) return { action, revision } as const;
  if (action === "reference" && text(raw.name) && /^[a-z][a-z0-9-]{0,47}$/.test(raw.name) &&
      (raw.mode === "append" || raw.mode === "restore") &&
      (raw.approval === undefined ? n === 4 : n === 5 && text(raw.approval) && /^[a-f0-9]{64}$/.test(raw.approval))) {
    return { action, name: raw.name, mode: raw.mode, revision, ...(raw.approval ? { approval:raw.approval } : {}) } as const;
  }
  if ((action === "save" || action === "discard") && n === 2) return { action, revision } as const;
  if ((action === "activate" || action === "restore") && rev(assistantRevision) && n === 3) return { action, revision, assistantRevision } as const;
  const learning = source === undefined ? undefined : sourceOf(source);
  if (learning === null || (learning && !learning.learnings.length && !base)) return null;
  const { researchTopic, reference } = raw;
  if (researchTopic !== undefined && (!text(researchTopic) || !/^[\p{L}\p{N} ,()-]{3,180}$/u.test(researchTopic))) return null;
  if (reference !== undefined && (!text(reference) || !/^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(reference))) return null;
  if (action !== "turn" || !text(message) || !message.trim() || message.length > 1800 ||
      (base !== undefined && (!text(base) || !base.trim() || base.length > 1024)) ||
      n !== 3 + [base, learning, reference, researchTopic].filter(v => v !== undefined).length) return null;
  return { action, revision, message, ...(researchTopic ? { researchTopic } : {}), ...(reference ? { reference } : {}), ...(base === undefined ? {} : { base }), ...(learning === undefined ? {} : { source: learning }) } as const;
}

function stepValid(s: unknown) {
  if (!record(s) || !text(s.name) || !record(s.config) || !record(s.transform)) return false;
  const { code, tests } = s.transform;
  return text(code) && Array.isArray(tests) && tests.length >= 2 &&
    tests.every(t => record(t) && text(t.input) && text(t.expected));
}

function view(raw: unknown, request: NonNullable<ReturnType<typeof parse>>) {
  if (!record(raw)) return null;
  if (request.action === "library") {
    if (!Array.isArray(raw.skills) || raw.skills.length > 512) return null;
    const skills = raw.skills.map(creatorLibrarySelection);
    if (skills.some(skill => !skill) || new Set(skills.map(skill => skill?.name)).size !== skills.length) return null;
    return { skills };
  }
  if (request.action === "documents" || request.action === "grantDocument") {
    const { documents, added } = raw;
    if (!list(documents) || !documents.every(v => /^[a-z][a-z0-9-]{0,47}$/.test(v)) ||
        (request.action === "grantDocument" && (!text(added) || !documents.includes(added)))) return null;
    return request.action === "documents" ? { documents } : { documents, added };
  }
  if (request.action === "activity") {
    const { activity } = raw;
    return activity === null || (text(activity) && ["researching","checking","grouping","drafting","chatting"].includes(activity)) ? { activity } : null;
  }
  if (request.action === "reference") {
    const { target, before, after, token, written } = raw;
    if (!text(target) || !(isAbsolute(target) || win32.isAbsolute(target)) || !text(token) || !/^[a-f0-9]{64}$/.test(token) ||
        written !== !!request.approval || (written && token !== request.approval) ||
        typeof before !== "string" || typeof after !== "string" || before.length > 49152 || after.length > 49152 ||
        before === after || (request.mode === "append" && !after.startsWith(before))) return null;
    return { target, before, after, token, written };
  }
  if (request.action === "previous") {
    if (!request.restore) return raw.previous === null || text(raw.previous) ? { previous: raw.previous } : null;
    if (!record(raw.source) || raw.source.assistantId !== request.assistantId || !record(raw.plan) || raw.plan.name !== request.skill || !text(raw.base)) return null;
    return { previous: raw.base.split(/[\\/]/).pop() };
  }
  if (request.action === "inspect") {
    if (!request.source) return null;
    const lines = new Set(request.source.learnings.map(item => item.line));
    if (!Array.isArray(raw.problems) || raw.problems.some(p => !record(p) || !rev(p.line) || !lines.delete(p.line) ||
      !text(p.reason) || p.reason.length > 120)) return null;
    return { problems: raw.problems.map(({ line, reason }) => ({ line, reason })) };
  }
  const { revision, messages, base, plan, ready, folder, costUsd, audit } = raw;
  const workspace = raw.workspace === undefined ? undefined : creatorWorkspace(raw.workspace);
  if (workspace === null || ((request.action === "workspace" || request.action === "import" || request.action === "invalidate" || request.action === "attach") && !workspace) ||
      ((request.action === "import" || request.action === "invalidate" || request.action === "attach") && workspace?.id !== request.workspaceId)) return null;
  const source = raw.source === undefined ? undefined : sourceOf(raw.source);
  if (source === null ||
      ("source" in request && request.source !== undefined && !sameSelection({ source: request.source }, { source: source ?? undefined })) ||
      ((request.action === "activate" || request.action === "restore") && (!source || !folder)) || (request.action === "attach" && ready)) return null;
  if (!rev(revision) || typeof ready !== "boolean" ||
      (request.revision !== undefined && ((request.action === "activate" || request.action === "restore") ? revision !== request.revision : request.action === "workspace" || request.action === "attach" ? revision < request.revision : revision <= request.revision)) ||
      !Array.isArray(messages) || messages.length > 512 || !messages.every(m => record(m) && (m.role === "user" || m.role === "assistant") && text(m.text)) ||
      (base !== undefined && !text(base)) ||
      (costUsd !== null && (typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd < 0))) return null;
  if (plan !== undefined && (!record(plan) || !text(plan.name) || !text(plan.intent) ||
      !list(plan.capabilities) || (plan.capabilities as unknown[]).length > 32 || !list(plan.scenarios) || (plan.scenarios as unknown[]).length > 32 || !list(plan.boundaries) ||
      !text(plan.instructions) || (plan.step !== undefined && !stepValid(plan.step)))) return null;
  if ((audit !== undefined && (!text(audit) || !audit.trim() || audit.length > 16000)) || (ready && (!plan || !audit)) || (request.action === "save" && !folder) ||
      (folder !== undefined && (!plan || !text(folder) || !(isAbsolute(folder) || win32.isAbsolute(folder))))) return null;
  const batches = raw.batches;
  if (batches !== undefined && (!source || !Array.isArray(batches) || batches.length > 103 ||
    batches.some((batch, index) => {
      if (!record(batch) || !text(batch.exceptions) || !Array.isArray(batch.themes) || !batch.themes.length || batch.themes.length > 6 ||
          batch.themes.some(t => !record(t) || !text(t.capability) || !text(t.guidance) || !Array.isArray(t.lines))) return true;
      const lines = batch.themes.flatMap(t => t.lines);
      const rows = source.learnings.slice(index * 40, index * 40 + 40);
      return !rows.length || lines.length !== rows.length || rows.some(row => !lines.includes(row.line));
    }))) return null;
  const coverage = raw.coverage;
  if (coverage !== undefined && (!Array.isArray(coverage) || coverage.length > 4096 ||
      coverage.some(row => !record(row) || !Array.isArray(row.lines) || !row.lines.every(rev) || !rev(row.capability) ||
        !text(row.treatment) || typeof row.unresolved !== "boolean"))) return null;
  if (ready && source && (source.learnings.length > 1 || (Array.isArray(batches) && batches.length > 0))) {
    if (!Array.isArray(coverage) || !record(plan) || !Array.isArray(plan.capabilities) || !text(plan.instructions)) return null;
    const selected = new Set(source.learnings.map(ref => ref.line));
    for (const row of coverage) {
      if (!record(row) || row.unresolved !== false || !rev(row.capability) || row.capability < 1 || row.capability > plan.capabilities.length ||
          !text(row.treatment) || !row.treatment || !plan.instructions.includes(row.treatment) || !Array.isArray(row.lines) ||
          row.lines.some(line => !selected.delete(line))) return null;
    }
    if (selected.size) return null;
  }
  const { before, preview, reference, referenceText, research } = raw;
  if ([before, preview, reference, referenceText].some(v => v !== undefined && !text(v))) return null;
  if (research !== undefined && (!record(research) || !Array.isArray(research.sources) || research.sources.length > 16 ||
      research.sources.some(s => !record(s) || !text(s.title) || !text(s.url) || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][\w./~%+#?=&:-]*)?$/i.test(s.url) || !text(s.finding)))) return null;
  if (raw.dependencies !== undefined && !list(raw.dependencies)) return null;
  const { candidate, outcome, restartRequired } = raw;
  if (restartRequired !== undefined && restartRequired !== true) return null;
  if (outcome !== undefined && (!text(outcome) || !["failed","clarifying","declined"].includes(outcome))) return null;
  if (candidate !== undefined && (!text(candidate) || candidate.trim().length < 3 || candidate.length > 120 || /[\u0000-\u001f\u007f]/.test(candidate))) return null;
  const summary = raw.summary === undefined ? undefined : creatorSummary(raw.summary);
  const pendingAction = raw.pendingAction === undefined ? undefined : creatorPendingAction(raw.pendingAction, revision);
  const librarySkill = raw.librarySkill === undefined ? undefined : creatorLibrarySelection(raw.librarySkill);
  if (summary === null || pendingAction === null || librarySkill === null || (ready && pendingAction) ||
      (pendingAction?.kind === "research" && pendingAction.topic !== candidate)) return null;
  return { workspace, candidate, outcome, restartRequired, summary, pendingAction, librarySkill, dependencies: raw.dependencies, revision, messages, base, plan, ready, folder, costUsd, audit, source, batches, coverage, before, preview, reference, referenceText, research };
}

export function registerSkillCreatorRoute(app: Hono, deps: SkillWriteRouteDeps, upgradeWebSocket?: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>) {
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: "body_too_large" }, 413) }));
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  let busy = false;
  const args = ["skill", "creator"];
  const invoke = (creator: object, requireWorkspace = false, timeoutMs = 60_000) =>
    run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot, requiredCommandUsage: "skill creator --stdin",
      ...(requireWorkspace ? { requiredCreatorWorkspaceVersion: 1 } : {}), timeoutMs, input: { creator } });
  type Draft = CreatorState & { ready: boolean; workspace?: NonNullable<ReturnType<typeof creatorWorkspace>> };
  const projected = (raw: unknown): Draft | null => {
    const value = view(raw, { action: "read" });
    return value && "messages" in value ? value as Draft : null;
  };
  let active: Draft | undefined;
  const openId = () => active?.workspace ? creatorTaskId(active.workspace) : undefined;
  const running = () => {
    const rt = creatorChatRuntime();
    const id = openId();
    return !!rt && !!id && answerOpenOf(rt.manager, id);
  };
  const update = (draft: Draft) => { active = draft; };
  if (upgradeWebSocket) {
    app.post("/api/org/skill-creator/chat", guard, async c => {
      const rt = creatorChatRuntime();
      if (!rt || !await chatOriginAllows(c)) return c.json({ error: "skill_creator_unavailable" }, 503);
      const raw: unknown = await c.req.json().catch(() => null);
      if (!record(raw) || !rev(raw.revision) || Object.keys(raw).some(k => !["revision", "base", "source", "resume", "reference", "librarySkill"].includes(k)) ||
          (raw.resume !== undefined && raw.resume !== true)) return c.json({ error: "invalid_creator" }, 400);
      const { resume, ...selection } = raw;
      const request = parse({ action: "workspace", ...selection });
      if (!request || request.action !== "workspace") return c.json({ error: "invalid_creator" }, 400);
      if (busy) return c.json({ error: "creator_busy" }, 429);
      busy = true;
      try {
        const outcome = await invoke({ action: "read" }, true);
        let draft = outcome.kind === "ok" ? projected(outcome.reply.creator) : null;
        if (!draft) return c.json({ error: "skill_creator_unavailable" }, 503);
        if (draft.revision !== request.revision) return c.json({ error: "creator_changed" }, 409);
        const exists = !!(draft.workspace || draft.messages.length || draft.folder || draft.base || draft.source);
        if (exists && (draft.source?.assistantId !== request.source?.assistantId ||
            (!resume && !sameSelection(draft, { base: request.base, source: request.source }))))
          return c.json({ error: "creator_changed" }, 409);
        if (draft.folder) return c.json({ error: "creator_changed" }, 409);
        const preparedRequest = exists ? { action: "workspace" as const, revision: request.revision } : request;
        const prepared = await invoke(preparedRequest, true);
        const result = answerCliOutcome(c, prepared, args, reply => view(reply.creator, preparedRequest), { checkId: false, write: true, tag: "org-skill-creator", privateInput: true });
        if (!result.ok) return result.response;
        const verified = projected(result.value);
        if (draft.workspace && verified?.workspace?.id !== draft.workspace.id) return c.json({ error: "creator_changed" }, 409);
        draft = verified;
        if (!draft?.workspace) return c.json({ error: "skill_creator_unavailable" }, 503);
        const id = creatorTaskId(draft.workspace);
        const previous = openId();
        if (previous && previous !== id) {
          rt.manager.endTask(previous, "task_closed");
          if (rt.manager.isLive(previous)) return c.json({ error: "creator_busy" }, 429);
          rt.tasks.forget(previous);
        }
        if (!rt.tasks.bind(draft.workspace)) return c.json({ error: "creator_workspace_unavailable" }, 409);
        update(draft);
        const refusal = upgradeRefusal(rt.deps, id);
        if (refusal) return c.json({ error: refusal.code, detail: refusal.message, directory: draft.workspace.directory }, 403);
        return c.json({ id, draft }, 200, { "Cache-Control": "no-store" });
      } finally { busy = false; }
    });
    app.get("/api/org/skill-creator/chat/:id/ws", hostAllowlist(deps.honoHost), deps.operatorGuard,
      async (c, next) => {
        const rt = creatorChatRuntime();
        if (!rt || !await chatOriginAllows(c) || openId() !== c.req.param("id") || upgradeRefusal(rt.deps, c.req.param("id")))
          return c.json({ error: "task_not_found" }, 404);
        await next();
      }, upgradeWebSocket(c => {
        const rt = creatorChatRuntime();
        const id = c.req.param("id") ?? "";
        if (!rt || id !== openId() || upgradeRefusal(rt.deps, id)) throw new Error("creator_workspace_unavailable");
        return chatWsEvents({
          attachWhenReady: rt.manager.attachWhenReady.bind(rt.manager),
          async handle(taskId, frame, session, reply) {
            if (taskId !== openId()) return new ChatRefusal("task_not_found");
            const refusal = upgradeRefusal(rt.deps, taskId);
            if (refusal) {
              rt.manager.endTask(taskId, "task_closed");
              return refusal;
            }
            if (frame.type !== "send") return rt.manager.handle(taskId, frame, session, reply);
            if (busy) return new ChatRefusal("invalid_frame", "A skill review is in progress.");
            if (!active?.workspace || active.folder) return new ChatRefusal("invalid_frame", "This skill has already been saved.");
            busy = true;
            try {
              if (active.ready) {
                const request = { action: "invalidate", revision: active.revision, workspaceId: active.workspace.id };
                const result = await invoke(request, true);
                const draft = result.kind === "ok" ? projected(result.reply.creator) : null;
                if (!draft || draft.ready || draft.workspace?.id !== active.workspace.id)
                  return new ChatRefusal("invalid_frame", "The reviewed draft changed. Check the saved draft before continuing.");
                update(draft);
              }
              return await rt.manager.handle(taskId, frame, session, reply);
            } finally { busy = false; }
          },
        }, id);
      }));
    app.post("/api/org/skill-creator/chat/:id/summary", guard, async c => {
      const rt = creatorChatRuntime();
      const id = c.req.param("id");
      const task = rt?.tasks.get(id);
      if (!task || id !== openId() || !rt || upgradeRefusal(rt.deps, id) || !await chatOriginAllows(c)) return c.json({ error: "task_not_found" }, 404);
      return c.json({ summary: creatorSummary(creatorSummaryFile(task.cwd)) ?? null, revision: active?.revision }, 200, { "Cache-Control": "no-store" });
    });
  }
  app.post("/api/org/skill-creator", guard, async c => {
    const request = parse(await c.req.json().catch(() => null));
    if (!request || request.action === "workspace" || request.action === "invalidate" || request.action === "turn") return c.json({ error: "invalid_creator" }, 400);
    const readOnly = ["read", "inspect", "library", "documents", "activity"].includes(request.action);
    if (!readOnly && (busy || running())) return c.json({ error: "creator_busy" }, 429);
    if (!readOnly) busy = true;
    try {
      const rt = creatorChatRuntime();
      const id = openId();
      if ((request.action === "import" || request.action === "attach") && (!id || !active?.workspace || active.workspace.id !== request.workspaceId || !rt?.tasks.get(id)))
        return c.json({ error: "creator_changed" }, 409);
      if (request.action === "discard" && id && rt) {
        rt.manager.endTask(id, "task_closed");
        const deadline = Date.now() + 10_000;
        while (rt.manager.isLive(id) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
        if (rt.manager.isLive(id)) return c.json({ error: "creator_busy" }, 429);
      }
      const outcome = await invoke(request, request.action === "import" || request.action === "attach", request.action === "import" ? 405_000 :
        request.action === "reference" ? 150_000 : ["activate", "restore", "previous"].includes(request.action) ? 255_000 : 60_000);
      if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported") return c.json({ error: "skill_creator_unavailable" }, 503);
      const result = answerCliOutcome(c, outcome, args, reply => view(reply.creator, request),
        { checkId: false, write: !readOnly, tag: "org-skill-creator", privateInput: true });
      if (!result.ok) return result.response;
      if (request.action === "discard") {
        if (id) rt?.tasks.forget(id);
        active = undefined;
      } else if (request.action !== "read" || !busy) {
        const draft = projected(result.value);
        if (draft?.workspace && draft.workspace.id === active?.workspace?.id) update(draft);
      }
      return c.json(result.value, 200, { "Cache-Control": "no-store" });
    } finally { if (!readOnly) busy = false; }
  });
}
