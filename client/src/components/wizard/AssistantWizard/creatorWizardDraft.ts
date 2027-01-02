import type { ObservationSources, SourceChoice, ClaudeObservation, CodexObservation, ObservationHistory } from "../../../lib/assistantWizardApi";
import type { AssistantCreatorSetup } from "../../../lib/skillCreatorApi";
import { focusDraft } from "../../../lib/learningFocus";
import { INITIAL_STATE, type AssistantWizardAnswers } from "./assistantWizardState";

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
function history(value: unknown): ObservationHistory | undefined {
  if (!object(value) || !object(value.start)) return undefined;
  const {start, alias} = value;
  if (alias !== undefined && !text(alias)) return undefined;
  if (start.kind === "all" || start.kind === "now") return {start:{kind:start.kind},alias};
  if (start.kind === "date" && text(start.at)) return {start:{kind:"date",at:start.at},alias};
  return undefined;
}
function choice<T>(value: unknown, session: (row: Record<string,unknown>, parsed: ObservationHistory | undefined) => T | undefined): SourceChoice<T> | undefined {
  if (!object(value)) return undefined;
  if (value.mode === "none") return {mode:"none"};
  if (value.mode === "projects" && strings(value.projects)) return {mode:"projects",projects:value.projects};
  if (value.mode !== "sessions" || !Array.isArray(value.sessions) || value.sessions.length > 32) return undefined;
  const sessions: T[] = [];
  for (const row of value.sessions) {
    if (!object(row)) return undefined;
    const parsed = history(row.history);
    if (row.history !== undefined && !parsed) return undefined;
    const entry = session(row,parsed);
    if (!entry) return undefined;
    sessions.push(entry);
  }
  return {mode:"sessions",sessions};
}
function parseSources(raw: unknown): ObservationSources | undefined {
  if (!object(raw)) return undefined;
  const claude = choice<ClaudeObservation>(raw.claude,(row,history) => text(row.sessionId)&&text(row.project)?{sessionId:row.sessionId,project:row.project,history}:undefined);
  const codex = choice<CodexObservation>(raw.codex,(row,history) => text(row.threadId)&&text(row.project)&&(row.rollout===undefined||text(row.rollout))?{threadId:row.threadId,project:row.project,rollout:row.rollout,history}:undefined);
  if (!claude || !codex) return undefined;
  const modes: ObservationSources["modes"] = {};
  if (raw.modes !== undefined) {
    if (!object(raw.modes)) return undefined;
    for (const client of ["claude","codex"] as const) {
      const mode = raw.modes[client];
      if (mode === undefined) continue;
      if (!object(mode) || typeof mode.learnFromMe !== "boolean" || typeof mode.followWork !== "boolean") return undefined;
      modes[client]={learnFromMe:mode.learnFromMe,followWork:mode.followWork};
    }
  }
  return {claude,codex,modes};
}

// A saved setup is an editable draft. The skill is checked again and the ordinary create path validates access before writing.
export function restoreCreatorWizard(setup: AssistantCreatorSetup | undefined): {answers:Partial<AssistantWizardAnswers>;sources?:ObservationSources;focus?:string} {
  const raw=setup?.wizard;
  const answers:Partial<AssistantWizardAnswers> = {};
  if (!object(raw) || !object(raw.answers)) return {answers};
  const input = raw.answers;
  for (const key of ["purpose","outputName","name","id","readRoots","writeRoots","budgetUsd","budgetModel","learningModel","scheduleKey"] as const) {
    if (text(input[key])) answers[key]=input[key];
  }
  if (typeof input.idTouched === "boolean") answers.idTouched=input.idTouched;
  if (strings(input.protectedReadRoots)) answers.protectedReadRoots=input.protectedReadRoots;
  if (input.stage === "watches" || input.stage === "proposes" || input.stage === "acts") answers.stage=input.stage;
  if (input.approver === "you" || input.approver === "superior") answers.approver=input.approver;
  if (input.reportsTo===null || text(input.reportsTo)) answers.reportsTo=input.reportsTo;
  if (input.wakeKind === "schedule" || input.wakeKind === "event") answers.wakeKind=input.wakeKind;
  if (object(input.wakeEvent) && text(input.wakeEvent.type) && text(input.wakeEvent.label) && (input.wakeEvent.from===null||text(input.wakeEvent.from))) answers.wakeEvent={type:input.wakeEvent.type,label:input.wakeEvent.label,from:input.wakeEvent.from};
  const skill=input.skillChoice;
  if (object(skill)) {
    if (skill.kind === "folder" && text(skill.folder)) answers.skillChoice={kind:"folder",folder:skill.folder};
    if (skill.kind === "assistant" && text(skill.assistantId) && text(skill.skill)) answers.skillChoice={kind:"assistant",assistantId:skill.assistantId,skill:skill.skill};
  }
  if (Array.isArray(input.sharedSkills) && input.sharedSkills.every(row=>object(row)&&text(row.name)&&text(row.sha256))) answers.sharedSkills=input.sharedSkills.map(row=>({name:row.name,sha256:row.sha256}));
  // Do not restore a checked skill or a pending external check as proof of readiness.
  answers.checkedSkill=INITIAL_STATE.answers.checkedSkill;
  const learningFocus=focusDraft(raw.learningFocus);
  if (learningFocus) answers.learningFocus=learningFocus;
  return {answers,sources:parseSources(raw.sources),focus:text(raw.focus)?raw.focus:undefined};
}

export function creatorWizardSnapshot(setup: AssistantCreatorSetup | undefined, answers: AssistantWizardAnswers, sources: ObservationSources, focus?:string): AssistantCreatorSetup {
  const {checkedSkill: _checked, keptNonGoals: _goals, checkTaskId: _task, checkTaskSkill: _taskSkill, detachedTaskId: _detached, learningFocus, ...editable} = answers;
  return {...setup,name:answers.name,id:answers.id,purpose:answers.purpose,outputName:answers.outputName,stage:answers.stage,reportsTo:answers.reportsTo??"",approver:answers.approver,
    wizard:{answers:editable,sources,...(focus!==undefined?{focus}:{}),...(learningFocus?{learningFocus}:{})}};
}
