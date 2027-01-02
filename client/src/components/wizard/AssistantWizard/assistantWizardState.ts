import type { LearningFocus } from "../../../lib/learningFocus";
import type { SharedSkillRef } from "../../../lib/sharedSkillApi";
/*
 * assistantWizardState — the new-assistant wizard's reducer, flight-plan rows
 * and the record Finish sends (assistant-sessions WU 9A, AS-13, mockup 9).
 *
 * Five steps: (1) how to start, (2) create or choose a skill, (3) the skill check,
 * (4) wake, output, stage, approver, (5) name, place, roots, budget.
 *
 * The record is the assistant without `rev` as Leadwright's
 * `schemas/leadwright-state.schema.json` (vendored, origin/main 03c35ea)
 * defines it. In `watches` nobody approves: the approver is greyed and NOT
 * sent (Leadwright stores its default). Fields the wizard does not ask for
 * get the values a new assistant starts with: learnings in `learnings.md`
 * below its own folder, one task at a time, the balanced model, active.
 */
import type { FlightRow } from "../IntentWizard/types";

export type Stage = "watches" | "proposes" | "acts";

export const TOTAL_STEPS = 5;

export interface ScheduleOption {
  key: string;
  label: string;
  cron: string;
}

export const SCHEDULE_OPTIONS: ScheduleOption[] = [
  { key: "weekdays-8", label: "Every weekday at 08:00", cron: "0 8 * * 1-5" },
  { key: "daily-8", label: "Every day at 08:00", cron: "0 8 * * *" },
  { key: "twice-daily", label: "Twice a day (08:00 and 20:00)", cron: "0 8,20 * * *" },
  { key: "hourly", label: "Every hour", cron: "0 * * * *" },
];

/** Step 2's choice: the skill of an existing assistant, or a skill folder by its absolute path. */
export type SkillChoice = { kind: "assistant"; assistantId: string; skill: string } | { kind: "folder"; folder: string };

export interface WakeEvent {
  type: string;
  from: string | null;
  label: string;
}

export interface AssistantWizardAnswers {
  purpose: string;
  skillChoice: SkillChoice | null;
  /** The skill's name as the synchronous check reported it (what the record stores). */
  checkedSkill: string | null;
  /** NG ids the operator keeps ticked. */
  keptNonGoals: string[];
  /** The intent/upgrade task, once created. */
  checkTaskId: string | null;
  /** The skill that task was created for (WU 9B): a later skill pick does not silently adopt it. */
  checkTaskSkill: string | null;
  /** A task the operator stopped waiting for: it stays on the board, and no second one is offered. */
  detachedTaskId: string | null;
  wakeKind: "schedule" | "event";
  scheduleKey: string;
  wakeEvent: WakeEvent | null;
  outputName: string;
  stage: Stage;
  approver: "you" | "superior";
  name: string;
  id: string;
  idTouched: boolean;
  reportsTo: string | null;
  readRoots: string;
  protectedReadRoots: string[];
  writeRoots: string;
  budgetUsd: string;
  budgetModel: string;
  learningModel?: string;
  sharedSkills?: SharedSkillRef[];
  learningFocus?: LearningFocus;
}

export interface AssistantWizardState {
  /** 0-indexed: 0..4. */
  step: number;
  answers: AssistantWizardAnswers;
}

export const INITIAL_STATE: AssistantWizardState = {
  step: 0,
  answers: {
    purpose: "",
    skillChoice: null,
    checkedSkill: null,
    keptNonGoals: [],
    checkTaskId: null,
    checkTaskSkill: null,
    detachedTaskId: null,
    wakeKind: "schedule",
    scheduleKey: SCHEDULE_OPTIONS[0].key,
    wakeEvent: null,
    outputName: "",
    stage: "watches",
    approver: "you",
    name: "",
    id: "",
    idTouched: false,
    reportsTo: null,
    readRoots: "",
    protectedReadRoots: [],
    writeRoots: "",
    budgetUsd: "",
    budgetModel: "",
    learningModel: "inherit",
  },
};

export type AssistantWizardAction =
  | { t: "next" }
  | { t: "back" }
  | { t: "set"; patch: Partial<AssistantWizardAnswers> }
  | { t: "pickSkill"; choice: SkillChoice }
  | { t: "checked"; skill: string; nonGoals: string[] }
  | { t: "setName"; name: string }
  | { t: "setId"; id: string };

/** Lowercase kebab-case from a display name: Leadwright's assistant id rule. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function assistantWizardReducer(state: AssistantWizardState, action: AssistantWizardAction): AssistantWizardState {
  const a = state.answers;
  switch (action.t) {
    case "next":
      return { ...state, step: Math.min(TOTAL_STEPS - 1, state.step + 1) };
    case "back":
      return { ...state, step: Math.max(0, state.step - 1) };
    case "set":
      return { ...state, answers: { ...a, ...action.patch } };
    case "pickSkill":
      // A different skill invalidates the check. The intent task is never dropped here: it belongs to this
      // wizard session, and Finish waits for it whatever skill is picked afterwards (AS-13).
      if (skillCheckTarget(action.choice) === skillCheckTarget(a.skillChoice)) return { ...state, answers: { ...a, skillChoice: action.choice } };
      return { ...state, answers: { ...a, skillChoice: action.choice, checkedSkill: null, keptNonGoals: [] } };
    case "checked":
      return { ...state, answers: { ...a, checkedSkill: action.skill, keptNonGoals: a.checkedSkill === action.skill ? a.keptNonGoals : action.nonGoals } };
    case "setName":
      return { ...state, answers: { ...a, name: action.name, id: a.idTouched ? a.id : slugify(action.name) } };
    case "setId":
      return { ...state, answers: { ...a, id: action.id, idTouched: true } };
  }
}

/** The skill check's target: an assistant id, or the absolute skill folder. */
export function skillCheckTarget(choice: SkillChoice | null): string | null {
  if (choice === null) return null;
  return choice.kind === "assistant" ? choice.assistantId : choice.folder.trim() || null;
}

const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const UNC_RE = /^\\\\[^\\]+\\[^\\]+/;

/** An absolute path with no `..` segment (Leadwright refuses relative roots). */
export function isAbsolutePath(p: string): boolean {
  if (!p || p.split(/[\\/]/).some((s) => s === "..")) return false;
  return p.startsWith("/") || WINDOWS_DRIVE_RE.test(p) || UNC_RE.test(p);
}

export function pathLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

export const ASSISTANT_ID_RE = /^(?!you$)[a-z0-9][a-z0-9-]*$/;

export interface FinishCheck {
  ok: boolean;
  /** Why Finish is not available yet, in plain words; null when ok. */
  blocker: string | null;
}

/**
 * Whether Finish may run. `taskStatus` is the intent task's status (undefined
 * while it is unknown): a task that exists and is not done or failed blocks
 * Finish (AS-13: the wizard cannot finish while its intent task runs).
 */
export function finishCheck(a: AssistantWizardAnswers, existingIds: readonly string[], taskStatus: string | undefined): FinishCheck {
  const no = (blocker: string): FinishCheck => ({ ok: false, blocker });
  if (a.checkTaskId !== null && taskStatus !== "done" && taskStatus !== "failed") return no("The skill check's intent step is still running. Finish waits for it (step 3 shows its state).");
  if (a.checkedSkill === null) return no("Run the skill check first (step 3).");
  if (!a.name.trim()) return no("Give it a name.");
  if (!ASSISTANT_ID_RE.test(a.id)) return no("The id must be lowercase letters, digits and hyphens.");
  if (existingIds.includes(a.id)) return no(`An assistant with the id "${a.id}" already exists.`);
  if (!a.outputName.trim()) return no("Say what it hands on (step 4).");
  if (a.wakeKind === "event" && a.wakeEvent === null) return no("Pick the event that wakes it (step 4).");
  if (a.stage !== "watches" && a.approver === "superior" && a.reportsTo === null) return no("Approved by the assistant above it needs a place under another assistant.");
  if (![...pathLines(a.readRoots), ...pathLines(a.writeRoots)].every(isAbsolutePath)) return no("Every folder must be an absolute path.");
  const usd = budgetUsd(a.budgetUsd);
  if (a.budgetUsd.trim() !== "" && usd === null) return no("The weekly budget must be zero or greater, or empty for no cap.");
  if (usd !== null && usd > 0 && !a.learningModel && !isBudgetModel(a.budgetModel)) return no("Choose the Claude model for a positive weekly budget.");
  return { ok: true, blocker: null };
}

/**
 * The record's `wake`: the picked schedule's cron, or the picked event. `currentCron` is an Edit's
 * cron that none of the presets covers, kept while its key is `current` (WU 9B).
 */
export function buildWake(a: AssistantWizardAnswers, currentCron: string | null = null): { schedule: string } | { event: { type: string; from?: string } } {
  if (a.wakeKind === "event" && a.wakeEvent !== null) {
    return { event: a.wakeEvent.from !== null ? { type: a.wakeEvent.type, from: a.wakeEvent.from } : { type: a.wakeEvent.type } };
  }
  if (a.scheduleKey === "current" && currentCron) return { schedule: currentCron };
  return { schedule: (SCHEDULE_OPTIONS.find((s) => s.key === a.scheduleKey) ?? SCHEDULE_OPTIONS[0]).cron };
}

/** The `state create` record (the assistant without rev). */
export function buildAssistantRecord(a: AssistantWizardAnswers): { id: string; record: Record<string, unknown> } {
  const wake = buildWake(a);
  const record: Record<string, unknown> = {
    name: a.name.trim(),
    skill: a.checkedSkill,
    reports_to: a.reportsTo,
    stage: a.stage,
    wake,
    output: { name: a.outputName.trim() },
    readRoots: pathLines(a.readRoots),
    protectedReadRoots: a.protectedReadRoots.filter((root) => pathLines(a.readRoots).includes(root)),
    writeRoots: pathLines(a.writeRoots),
    budget: { window: "rolling-7d", usd: budgetUsd(a.budgetUsd), pause_at: 0.85, hard_stop_at: 0.95,
      ...(isBudgetModel(a.budgetModel) ? { launch_model: a.budgetModel } : {}),
      ...(a.learningModel === undefined ? {} : { learning_model: a.learningModel }) },
    learnings_path: "learnings.md",
    max_concurrent_tasks: 1,
    model: "balanced",
    status: "active",
  };
  if (a.sharedSkills?.length) record.sharedSkills = a.sharedSkills;
  if (a.learningFocus) record.learningFocus = a.learningFocus;
  // Greyed in watches and not sent; otherwise "you" or the assistant above it, never itself.
  if (a.stage !== "watches") record.approver = a.approver === "you" ? "you" : a.reportsTo;
  return { id: a.id, record };
}

export function deriveRows(a: AssistantWizardAnswers): FlightRow[] {
  const schedule = SCHEDULE_OPTIONS.find((s) => s.key === a.scheduleKey);
  const wake = a.wakeKind === "event" ? a.wakeEvent?.label : schedule?.label;
  const skill = a.checkedSkill ?? (a.skillChoice?.kind === "assistant" ? a.skillChoice.skill : a.skillChoice?.folder);
  return [
    { key: "Starting point", value: a.purpose.trim(), answered: a.purpose.trim() !== "", why: "" },
    { key: "Skill", value: skill ? `/${skill}` : "", answered: !!skill, why: "" },
    { key: "Skill check", value: a.checkedSkill ? "checked" : "", answered: a.checkedSkill !== null, why: "" },
    {
      key: "Wakes, hands on, approved by",
      value: `${wake ?? ""}${a.outputName ? `; hands on ${a.outputName}` : ""}; ${a.stage}${a.stage === "watches" ? "" : a.approver === "you" ? ", approved by you" : ", approved by the assistant above it"}`,
      answered: a.outputName.trim() !== "",
      why: "",
    },
    { key: "Name and place", value: a.name.trim(), answered: a.name.trim() !== "", why: "" },
  ];
}

/** Shape of a specific model ID; pricing comes from Leadwright's catalogue. */
export const isBudgetModel = (model: string) => model.length <= 100 && /^claude-(?:sonnet|opus|haiku)-[0-9]{1,2}-[0-9]{1,2}$/.test(model);

/** A plain nonnegative decimal in dollars, or null (empty or not such a number). */
export function modelBudgetBlocker(a: AssistantWizardAnswers, defaults: { defaultModel?: string; defaultLearningModel?: string } | undefined, pricedModels: readonly string[] | undefined): string | undefined {
  const usd = budgetUsd(a.budgetUsd);
  if (usd === null || usd <= 0) return undefined;
  if (!pricedModels) return "Model pricing could not be verified. Check again before setting a positive budget.";
  const assistant = a.budgetModel || defaults?.defaultModel;
  const learning = a.learningModel === "inherit" ? defaults?.defaultLearningModel || assistant :
    a.learningModel === "assistant" || a.learningModel === undefined ? assistant : a.learningModel;
  const assistantValid = !!assistant && pricedModels.includes(assistant);
  const learningValid = !!learning && pricedModels.includes(learning);
  if (assistantValid && learningValid) return undefined;
  const fields = !assistantValid && !learningValid ? "work and learning" : !assistantValid ? "work" : "learning";
  return `Select a specific model version for ${fields} so Leadwright can check the cost before starting.`;
}

export function budgetUsd(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  return Number(t);
}
