/*
 * assistantEditState — the pure part of the assistant page's Edit dialogs
 * (assistant-sessions WU 9B, AS-14): a dialog keeps the new-assistant
 * wizard's answers (`assistantWizardState.ts`), seeded from the record as
 * the page (or a lost race, 412) shows it, and turns them back into the one
 * group's change the server sends to `leadwright state update --group`.
 * Same rules as the wizard's Finish (`finishCheck`, `buildWake`).
 */
import type { AssistantEditGroup, AssistantSettingsSnapshot } from "../../../lib/assistantEditApi";
import {
  INITIAL_STATE,
  SCHEDULE_OPTIONS,
  budgetUsd,
  buildWake,
  isAbsolutePath,
  isBudgetModel,
  pathLines,
  type AssistantWizardAnswers,
} from "../../wizard/AssistantWizard/assistantWizardState";
import { CURRENT_SCHEDULE_KEY } from "../../wizard/AssistantWizard/wizardFields";

const EVENT_LABEL: Record<string, string> = {
  triage_entry: "A triage entry arrives",
  campaign_stopped: "A campaign stops",
  watched_session_stopped: "A watched session stops",
  task_done: "A task is done",
  file_changed: "A watched file or folder changed",
};

/** A readable name for the current wake event until the picker's own labels arrive. */
export function eventLabel(type: string, from: string | null, nameOf: (id: string) => string = (id) => id): string {
  if (type === "output_approved") return `Output approved — ${from === null ? "another assistant" : nameOf(from)}`;
  return EVENT_LABEL[type] ?? type;
}

/** The wizard's answers for a record as it is: the dialogs edit these, as the wizard's steps do. */
export function answersFromSnapshot(s: AssistantSettingsSnapshot, nameOf?: (id: string) => string): AssistantWizardAnswers {
  const preset = SCHEDULE_OPTIONS.find((o) => o.cron === s.wakeSchedule);
  return {
    ...INITIAL_STATE.answers,
    checkedSkill: s.skill,
    wakeKind: s.wakeEvent !== null ? "event" : "schedule",
    scheduleKey: s.wakeSchedule === null ? SCHEDULE_OPTIONS[0].key : (preset?.key ?? CURRENT_SCHEDULE_KEY),
    wakeEvent: s.wakeEvent === null ? null : { type: s.wakeEvent, from: s.wakeFrom, label: eventLabel(s.wakeEvent, s.wakeFrom, nameOf) },
    outputName: s.output,
    stage: s.stage,
    approver: s.approver === "you" ? "you" : "superior",
    readRoots: s.readRoots.join("\n"),
    protectedReadRoots: s.protectedReadRoots ?? [],
    writeRoots: s.writeRoots.join("\n"),
    budgetUsd: s.budgetUsd === null ? "" : String(s.budgetUsd),
    budgetModel: s.budgetModel ?? "",
    learningModel: s.learningModel,
  };
}

/** The cron an Edit keeps when its key stays "current": one none of the presets covers. */
export function currentCron(s: AssistantSettingsSnapshot): string | null {
  return s.wakeSchedule !== null && !SCHEDULE_OPTIONS.some((o) => o.cron === s.wakeSchedule) ? s.wakeSchedule : null;
}

export type BuiltChange = { ok: true; change: Record<string, unknown> } | { ok: false; blocker: string };

/**
 * The change one dialog sends, or why Save is not available yet. `reportsTo` is the id the
 * assistant reports to (null: the operator), the only assistant that may approve it (AS-12).
 */
export function changeFor(group: Exclude<AssistantEditGroup, "schedules" | "setup-suggestions" | "focus" | "skill" | "stage" | "status" | "reporting">, a: AssistantWizardAnswers, base: AssistantSettingsSnapshot, reportsTo: string | null): BuiltChange {
  const no = (blocker: string): BuiltChange => ({ ok: false, blocker });
  switch (group) {
    case "wake-output":
      if (a.wakeKind === "event" && a.wakeEvent === null) return no("Pick the event that wakes it.");
      if (!a.outputName.trim()) return no("Say what it hands on.");
      return { ok: true, change: { wake: buildWake(a, currentCron(base)), outputName: a.outputName.trim() } };
    case "approver":
      if (a.approver === "you") return { ok: true, change: { approver: "you" } };
      if (reportsTo === null) return no("Approved by the assistant above it needs a place under another assistant.");
      return { ok: true, change: { approver: reportsTo } };
    case "roots": {
      const readRoots = pathLines(a.readRoots);
      const writeRoots = pathLines(a.writeRoots);
      if (![...readRoots, ...writeRoots].every(isAbsolutePath)) return no("Every folder must be an absolute path.");
      return { ok: true, change: { readRoots, writeRoots, protectedReadRoots: a.protectedReadRoots.filter((root) => readRoots.includes(root)) } };
    }
    case "budget": {
      const usd = budgetUsd(a.budgetUsd);
      if (usd === null && a.budgetUsd.trim() !== "") return no("The weekly budget must be zero or greater, or empty for no cap.");
      const model = isBudgetModel(a.budgetModel) ? a.budgetModel : undefined;
      if (usd !== null && usd > 0 && !a.learningModel && model === undefined && (base.budgetUsd === null || usd > base.budgetUsd)) return no("Choose the Claude model for a positive weekly budget.");
      return { ok: true, change: { usd,
        ...(a.budgetModel !== (base.budgetModel ?? "") ? { launchModel: model ?? null } : {}),
        ...(a.learningModel !== base.learningModel && a.learningModel !== undefined ? { learningModel: a.learningModel } : {}) } };
    }
  }
}

/** The lines a lost race shows: the record as Leadwright holds it now. */
export function snapshotLines(s: AssistantSettingsSnapshot, nameOf: (id: string) => string = (id) => id): Array<[string, string]> {
  const wake = s.wakeSchedule !== null ? `On a schedule (${s.wakeSchedule})` : s.wakeEvent !== null ? eventLabel(s.wakeEvent, s.wakeFrom, nameOf) : "not set";
  const roots = (list: string[]) => (list.length === 0 ? "Only its own folder" : list.join(", "));
  return [
    ["Skill", `/${s.skill}`],
    ["Stage", s.stage],
    ["Status", s.status],
    ["Runs", wake],
    ["Delivers", s.output],
    ["Approved by", s.stage === "watches" ? "Nobody: it only watches" : s.approver === "you" ? "You" : nameOf(s.approver)],
    ["Reads", roots(s.readRoots)],
    ["Writes", roots(s.writeRoots)],
    ["Budget", s.budgetUsd === null ? "No limit set" : `$${s.budgetUsd} per 7 days`],
  ];
}
