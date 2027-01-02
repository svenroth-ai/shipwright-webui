import { maintenanceArtifact, maintenanceChoiceRequest, maintenanceState } from "../core/creator-maintenance-contract.js";
import { isDeepStrictEqual } from "node:util";
import { isAbsolute, win32 } from "node:path";
import { creatorWorkspace } from "../chat/creator-workspace.js";
import { creatorLibrarySelection, creatorPendingAction, creatorSummary } from "../core/creator-conversation-contract.js";

export function record(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
const text = (v: unknown): v is string => typeof v === "string" && v.length <= 32768;
const list = (v: unknown) => Array.isArray(v) && v.every(text);
export const rev = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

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

type CreatorSelection = { base?: string; source?: NonNullable<ReturnType<typeof sourceOf>>; maintenance?: true | NonNullable<ReturnType<typeof maintenanceState>> };
export function sameSelection(left: CreatorSelection, right: CreatorSelection): boolean {
  return !!left.maintenance === !!right.maintenance && left.base === right.base && left.source?.assistantId === right.source?.assistantId &&
    (left.source?.learnings.length ?? 0) === (right.source?.learnings.length ?? 0) &&
    (left.source?.learnings ?? []).every(ref => right.source?.learnings.some(row => row.line === ref.line && row.hash === ref.hash));
}
export type CreatorState = CreatorSelection & { revision: number; messages: { role: "user" | "assistant"; text: string }[]; folder?: string };

export function parse(raw: unknown) {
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
      (raw.maintenance !== undefined && (raw.maintenance !== true || !base || !selected || selected.learnings.length || library || raw.reference)) ||
      n !== 2 + [base, selected, library, raw.reference, raw.maintenance].filter(v => v !== undefined).length) return null;
    return { action, revision, ...(base !== undefined ? { base } : {}), ...(selected ? { source: selected } : {}),
      ...(library ? { librarySkill: library } : {}), ...(raw.reference ? { reference: raw.reference } : {}), ...(raw.maintenance ? {maintenance:true as const} : {}) } as const;
  }
  if (action === "attach" && n === 4 && typeof raw.workspaceId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw.workspaceId)) {
    const librarySkill = raw.librarySkill === undefined ? undefined : creatorLibrarySelection(raw.librarySkill);
    if (librarySkill && raw.reference === undefined) return { action, revision, workspaceId: raw.workspaceId, librarySkill } as const;
    if (raw.librarySkill === undefined && text(raw.reference) && /^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(raw.reference))
      return { action, revision, workspaceId: raw.workspaceId, reference: raw.reference } as const;
    return null;
  }
  if (action === "maintenance-select" && n === 5 && typeof raw.workspaceId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw.workspaceId)) {
    const choice = maintenanceChoiceRequest(raw.review, raw.selected);
    return choice ? {action, revision, workspaceId:raw.workspaceId, ...choice} as const : null;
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
  if ((action === "activate" || action === "restore" || action === "saveAndActivate") && rev(assistantRevision)) {
    const comparisonId=raw.comparisonId;
    if (n===3 && comparisonId===undefined) return {action,revision,assistantRevision} as const;
    if (n===4 && action!=="restore" && typeof comparisonId==="string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(comparisonId)) return {action,revision,assistantRevision,comparisonId} as const;
    return null;
  }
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

const plainStepText = (value: string) => !value.includes("\0") && Buffer.from(value,"utf8").toString("utf8") === value;

function stepValid(s: unknown): s is { name: string; config: Record<string, unknown>; transform: Record<string, unknown> } {
  if (!record(s) || Object.keys(s).length !== 3 || !text(s.name) || !/^[a-z][a-z0-9-]{0,39}$/.test(s.name) || !record(s.config) || !record(s.transform) || Object.keys(s.transform).length !== 2) return false;
  const { code, tests } = s.transform;
  return text(code) && code.length > 0 && code.length <= 4096 && code.includes("=>") && plainStepText(code) &&
    Object.entries(s.config).every(([key, value]) => /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) &&
      (typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) || typeof value === "string" && value.length <= 500)) &&
    JSON.stringify(s.config).length <= 8192 &&
    Array.isArray(tests) && tests.length >= 2 && tests.length <= 6 &&
    tests.every(t => record(t) && Object.keys(t).length === 2 && text(t.input) && t.input.length <= 1024 && plainStepText(t.input) && text(t.expected) && t.expected.length <= 1024 && plainStepText(t.expected)) &&
    new Set(tests.map(t => t.input)).size === tests.length;
}
function stepsValid(raw: unknown, minimum = 0) {
  return Array.isArray(raw) && raw.length >= minimum && raw.length <= 8 && raw.every(stepValid) &&
    new Set(raw.map(step => step.name)).size === raw.length;
}

export function view(raw: unknown, request: NonNullable<ReturnType<typeof parse>>) {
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
      ((request.action === "activate" || request.action === "restore" || request.action === "saveAndActivate") && (!source || !folder)) || (request.action === "attach" && ready)) return null;
  const reusedReview = request.action === "import" && raw.creatorPrepareVersion === 1 && ready === true;
  const revisionMayStay = request.action === "workspace" || request.action === "attach" || reusedReview;
  if (!rev(revision) || typeof ready !== "boolean" ||
      (request.revision !== undefined && ((request.action === "activate" || request.action === "restore") ? revision !== request.revision : revisionMayStay ? revision < request.revision : revision <= request.revision)) ||
      !Array.isArray(messages) || messages.length > 512 || !messages.every(m => record(m) && (m.role === "user" || m.role === "assistant") && text(m.text)) ||
      (base !== undefined && !text(base)) ||
      (costUsd !== null && (typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd < 0))) return null;
  if (plan !== undefined && (!record(plan) || !text(plan.name) || !text(plan.intent) ||
      !list(plan.capabilities) || (plan.capabilities as unknown[]).length > 32 || !list(plan.scenarios) || (plan.scenarios as unknown[]).length > 32 || !list(plan.boundaries) ||
      !text(plan.instructions) || (plan.processOutline !== undefined && (!Array.isArray(plan.processOutline) || plan.processOutline.length > 12 || !plan.processOutline.every(step=>text(step)&&step.trim().length>0&&step.length<=160))) || (plan.step !== undefined && !stepValid(plan.step)) ||
      (plan.steps !== undefined && (!stepsValid(plan.steps, 1) || plan.step !== undefined)))) return null;
  const steps = raw.steps;
  if (steps !== undefined && (!record(plan) || !stepsValid(steps))) return null;
  if (Array.isArray(steps) && record(plan)) {
    const proposed = Array.isArray(plan.steps) ? plan.steps : plan.step !== undefined ? [plan.step] : [];
    if (proposed.some(step => !steps.some(effective => isDeepStrictEqual(effective, step)))) return null;
  }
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
        !text(row.treatment) || typeof row.unresolved !== "boolean" || (row.incorporated !== undefined && typeof row.incorporated !== "boolean")))) return null;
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
  const archivedLines = raw.archivedLines;
  if (archivedLines !== undefined) {
    if ((request.action !== "activate" && request.action !== "saveAndActivate") || !source || !Array.isArray(archivedLines) || archivedLines.length > 4096 ||
        new Set(archivedLines).size !== archivedLines.length ||
        archivedLines.some(line => !rev(line) || line < 1 || !source.learnings.some(ref => ref.line === line))) return null;
    const incorporated = new Set(Array.isArray(coverage) ? coverage.flatMap(row =>
      record(row) && row.incorporated === true && row.unresolved === false && Array.isArray(row.lines) ? row.lines : []) : []);
    if (archivedLines.some(line => !incorporated.has(line))) return null;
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
  const maintenance = raw.maintenance === undefined ? undefined : maintenanceState(raw.maintenance);
  if (maintenance === null || (maintenance && (!source || !base || source.learnings.length)) ||
      (request.action === "maintenance-select" && !maintenance?.choice)) return null;
  const remapping = raw.maintenanceArtifact === undefined ? undefined : maintenance && maintenanceArtifact(raw.maintenanceArtifact, maintenance);
  if (raw.maintenanceArtifact !== undefined && !remapping || (maintenance && ready && (!maintenance.choice || !remapping || maintenance.stale))) return null;
  if (raw.creatorPrepareVersion !== undefined && raw.creatorPrepareVersion !== 1) return null;
  if (request.action === "saveAndActivate" && raw.creatorPrepareVersion !== 1) return null;
  return { creatorPrepareVersion: raw.creatorPrepareVersion, workspace, candidate, outcome, restartRequired, summary, pendingAction, librarySkill, steps, archivedLines, dependencies: raw.dependencies, revision, messages, base, plan, ready, folder, costUsd, audit, source, batches, coverage, before, preview, reference, referenceText, research, ...(maintenance ? {maintenance} : {}), ...(remapping ? {maintenanceArtifact:remapping} : {}) };
}
