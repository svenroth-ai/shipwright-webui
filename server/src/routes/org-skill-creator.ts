import type { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import { chatWsEvents } from "../chat/chat-ws.js";
import { CreatorChatManager, CreatorTurnBlocked, sameSelection, type CreatorSelection, type CreatorState } from "./org-skill-creator-chat.js";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";
import { isAbsolute, win32 } from "node:path";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { LeadwrightCreatorBridge } from "../core/leadwright-creator-bridge.js";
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
  const source = raw.source === undefined ? undefined : sourceOf(raw.source);
  if (source === null ||
      ("source" in request && request.source !== undefined && JSON.stringify(request.source) !== JSON.stringify(source)) ||
      ((request.action === "activate" || request.action === "restore") && (!source || !folder))) return null;
  if (!rev(revision) || typeof ready !== "boolean" ||
      (request.revision !== undefined && ((request.action === "activate" || request.action === "restore") ? revision !== request.revision : revision <= request.revision)) ||
      !Array.isArray(messages) || messages.length > 512 || !messages.every(m => record(m) && (m.role === "user" || m.role === "assistant") && text(m.text)) ||
      (base !== undefined && !text(base)) ||
      (costUsd !== null && (typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd < 0))) return null;
  if (plan !== undefined && (!record(plan) || !text(plan.name) || !text(plan.intent) ||
      !list(plan.capabilities) || (plan.capabilities as unknown[]).length > 12 || !list(plan.scenarios) || (plan.scenarios as unknown[]).length > 12 || !list(plan.boundaries) ||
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
  if (research !== undefined && (!record(research) || !Array.isArray(research.sources) || research.sources.length > 4 ||
      research.sources.some(s => !record(s) || !text(s.title) || !text(s.url) || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[\w./~%+-]*)?$/i.test(s.url) || !text(s.finding)))) return null;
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
  return { candidate, outcome, restartRequired, summary, pendingAction, librarySkill, dependencies: raw.dependencies, revision, messages, base, plan, ready, folder, costUsd, audit, source, batches, coverage, before, preview, reference, referenceText, research };
}

export function registerSkillCreatorRoute(app: Hono, deps: SkillWriteRouteDeps, upgradeWebSocket?: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>) {
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: "body_too_large" }, 413) }));
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const bridge = deps.runOperatorCli || !deps.leadwrightCheckoutRoot ? undefined : new LeadwrightCreatorBridge(deps.leadwrightCheckoutRoot, deps.leadsRoot);
  let busy = false;
  let checking = false;
  const args = ["skill", "creator"];
  const nativeUsage = "skill creator --stdin";
  const invoke = (creator: object, requiredCommandUsage = nativeUsage, onStderrLine?: (line: string) => void, signal?: AbortSignal) =>
    run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot, requiredCommandUsage, requiredCreatorChatVersion: 1, requiredCreatorConversationVersion: 1,
      timeoutMs: onStderrLine ? 405_000 : 60_000, input: { creator }, onStderrLine, ...(signal ? { beforeDispatch: () => !signal.aborted } : {}) });
  const current = (reply: unknown): CreatorState | null => {
    const projected = view(reply, { action: "read" });
    return projected && "messages" in projected ? projected as CreatorState : null;
  };
  const manager = new CreatorChatManager({
    canStart: () => !busy,
    close: () => { void bridge?.close(); },
    async turn(request, onLine, signal) {
      if ((request.mode === "build" || request.restart) && bridge && !await bridge.close()) return null;
      const reply = bridge && request.mode === "chat" ? await bridge.chat(request, onLine, signal) :
        await invoke(request, nativeUsage, onLine, signal).then(outcome => outcome.kind === "ok" || outcome.kind === "refused" ? outcome.reply : null);
      if (!reply) return null;
      if (!reply.ok) throw new CreatorTurnBlocked(typeof reply.error?.code === "string" ? reply.error.code : undefined);
      const { restart: _restart, mode: _mode, librarySkill, ...legacy } = request;
      const check = parse({ ...legacy, action: "turn" });
      const projected = check && view(reply.creator, check);
      if (librarySkill && projected && "librarySkill" in projected && JSON.stringify(projected.librarySkill) !== JSON.stringify(librarySkill)) return null;
      return projected && "messages" in projected ? projected as CreatorState : null;
    },
    async cancel(revision) {
      const result = await invoke({ action: "cancel", revision });
      return result.kind === "ok" && record(result.reply.creator) && result.reply.creator.cancelled === true;
    },
  });
  if (upgradeWebSocket) {
    app.post("/api/org/skill-creator/chat", guard, async c => {
      const raw: unknown = await c.req.json().catch(() => null);
      if (!record(raw) || !rev(raw.revision) || Object.keys(raw).some(k => !["revision", "base", "source", "resume"].includes(k)) ||
          (raw.base !== undefined && (!text(raw.base) || !raw.base.trim() || raw.base.length > 1024)) ||
          (raw.resume !== undefined && raw.resume !== true)) return c.json({ error: "invalid_creator" }, 400);
      const source = raw.source === undefined ? undefined : sourceOf(raw.source);
      if (source === null || (source && !source.learnings.length && !raw.base)) return c.json({ error: "invalid_creator" }, 400);
      if (busy) return c.json({ error: "creator_busy" }, 429);
      busy = true;
      try {
        const outcome = manager.running ? null : await invoke({ action: "read" });
        const draft = outcome ? outcome.kind === "ok" ? current(outcome.reply.creator) : null : manager.draft;
        if (!draft) return c.json({ error: "skill_creator_unavailable" }, 503);
        if (draft.revision !== raw.revision) return c.json({ error: "creator_changed" }, 409);
        const existing = draft.messages.length > 0 || manager.running || !!draft.folder;
        if (existing && (draft.source?.assistantId !== source?.assistantId ||
            (!raw.resume && !sameSelection(draft, { base: raw.base as string | undefined, source: source ?? undefined })))) return c.json({ error: "creator_changed" }, 409);
        const selection: CreatorSelection = existing ? { ...(draft.base ? { base: draft.base } : {}), ...(draft.source ? { source: draft.source } : {}) } : { ...(raw.base ? { base: raw.base as string } : {}), ...(source ? { source } : {}) };
        const id = manager.open(draft, selection);
        return id ? c.json({ id }, 200, { "Cache-Control": "no-store" }) : c.json({ error: "creator_busy" }, 429);
      } finally { busy = false; }
    });
    app.get("/api/org/skill-creator/chat/:id/ws", hostAllowlist(deps.honoHost), deps.operatorGuard,
      async (c, next) => {
        if (!manager.has(c.req.param("id"))) return c.json({ error: "task_not_found" }, 404);
        await next();
      }, upgradeWebSocket(c => chatWsEvents(manager, c.req.param("id") ?? "")));
    app.post("/api/org/skill-creator/chat/:id/confirm", guard, async c => {
      const raw: unknown = await c.req.json().catch(() => null);
      if (!record(raw)) return c.json({ error: "invalid_creator" }, 400);
      if (!rev(raw.revision) || !((raw.kind === "research" && Object.keys(raw).length === 3 && text(raw.candidate)) ||
          (raw.kind === "build" && Object.keys(raw).length === 2))) return c.json({ error: "invalid_creator" }, 400);
      if (busy) return c.json({ error: "creator_busy" }, 429);
      const ok = raw.kind === "research" && text(raw.candidate) ? manager.confirmResearch(c.req.param("id"), raw.revision, raw.candidate) : manager.confirmBuild(c.req.param("id"), raw.revision);
      return ok ? c.json({ ok: true }) : c.json({ error: "creator_changed" }, 409);
    });
  }
  app.post("/api/org/skill-creator", guard, async c => {
    const request = parse(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: "invalid_creator" }, 400);
    const status = request.action === "activity";
    if (request.action === "read" && manager.running && manager.draft) return c.json(manager.draft, 200, { "Cache-Control": "no-store" });
    if (status ? checking : busy || manager.running) return c.json({ error: "creator_busy" }, 429);
    if (status) checking = true; else busy = true;
    try {
      if (!["read", "activity", "inspect", "library", "documents"].includes(request.action) && bridge && !await bridge.close()) return c.json({ error: "creator_busy" }, 429);
      const outcome = await run(deps.leadwrightCheckoutRoot, args, {
        leadsRoot: deps.leadsRoot, requiredCommandUsage: "skill creator --stdin", ...(request.action === "library" ? { requiredCreatorConversationVersion: 1 } : {}),
        // Research, drafting and audit can take 105 seconds each. Allow time for local checks between calls.
        timeoutMs: request.action === "turn" ? 405_000 : request.action === "reference" ? 150_000 : request.action === "activate" || request.action === "restore" || request.action === "previous" ? 255_000 : 60_000, input: { creator: request },
      });
      if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported")
        return c.json({ error: "skill_creator_unavailable" }, 503);
      const result = answerCliOutcome(c, outcome, args, reply => view(reply.creator, request),
        { checkId: false, write: !status && request.action !== "read" && request.action !== "inspect", tag: "org-skill-creator" });
      if (result.ok && ["discard", "save", "activate", "restore", "turn"].includes(request.action)) manager.invalidate();
      return result.ok ? c.json(result.value, 200, { "Cache-Control": "no-store" }) : result.response;
    } finally {
      if (status) checking = false; else busy = false;
    }
  });
}
