/*
 * types/org-assistant-wizard.ts — canonical shapes of the new-assistant
 * wizard's routes (assistant-sessions WU 9A, AS-13). Verbatim client mirror:
 * `client/src/lib/assistantWizardApi.ts` (CLAUDE.md DO-NOT #7), guarded by
 * `org-assistant-wizard-schema-sync.test.ts`. Flat interfaces only, so the
 * sync test can compare them field by field.
 *
 *   GET  /api/org/assistants/create-availability   -> CreateAvailabilityView
 *   GET  /api/org/assistants/wake-options          -> WakeOptionsView (`leadwright wake options --new`)
 *   GET  /api/org/assistants/skill-check?target=   -> SkillCheckView (`leadwright skill check <id|folder>`)
 *   POST /api/org/assistants/skill-check-task      -> CheckTaskCreatedView (`leadwright skill check-task create`)
 *   GET  /api/org/assistants/skill-check-task/:id  -> CheckTaskResultView (`leadwright skill check-task result`)
 *   POST /api/org/assistants                       -> AssistantCreatedView (`leadwright state create <id> --stdin`)
 */

/**
 * Whether the wizard may create an assistant. `present`: leadwright.json is
 * there and valid. `cli_ready`: the file is absent, but the configured
 * Leadwright CLI answers contract version 1, so the first create can make it.
 * `absent`: neither (the "not set up" state). `broken`: the file exists and
 * cannot be used (never treated as absent).
 */
export interface CreateAvailabilityView {
  availability: "present" | "cli_ready" | "absent" | "broken";
  /** Why it is not `present`/`cli_ready`, as a code (never a path or stderr). */
  reason: string | null;
}

/** One wake event the picker offers; `event` is exactly what `wake.event` stores. */
export interface WakeOptionView {
  type: string;
  from: string | null;
  label: string;
  /** `inactive` when the source assistant is inactive; null for a fixed event. */
  sourceStatus: string | null;
}

export interface WakeOptionsView {
  options: WakeOptionView[];
}

/** One CAP-n / SCN-n / NG-n line of the skill check's intent. */
export interface IntentItemView {
  id: string;
  text: string;
}

/** The skill check's intent: purpose (at most 80 words), CAP-n, SCN-n and NG-n (each at most five). */
export interface IntentView {
  purpose: string;
  source?: "derived" | "written";
  confirmed?: boolean;
  capabilities: IntentItemView[];
  scenarios: IntentItemView[];
  nonGoals: IntentItemView[];
}

/** The synchronous skill check: no task exists for it. */
export interface SkillCheckView {
  /** The skill's name below its skill root: what the assistant record stores. */
  skill: string;
  durationMs: number;
  intent: IntentView;
  underControl: boolean;
  changedSinceControl: boolean;
}

export interface CheckTaskCreatedView {
  snapshotDirectory: string;
  taskId: string;
  skill: string;
  assistant: string;
}

/** The intent/upgrade task's state; `changed` and `skillCommit` only once it is done. */
export interface CheckTaskResultView {
  taskId: string;
  status: "pending" | "done" | "failed";
  intent: IntentView | null;
  changed: string[];
  skillCommit: string | null;
  /** True when the task is done but its result file is missing or malformed. */
  resultProblem: boolean;
}

export interface AssistantCreatedView {
  id: string;
  name: string;
  stage: string;
  status: string;
  daemon?: { status: "stopped" | "running" | "unknown"; transition?: "starting" | "stopping"; startFailed?: true };
}


export interface AssistantModelCatalogue {
  models: string[];
  pricedModels: string[];
}

export interface EffectiveAssistantModels {
  legacy: boolean;
  assistantModel: string | null;
  learningModel: string | null;
  assessmentModel: string | null;
}
