/*
 * assistant-wizard-views.ts — projects the Leadwright CLI replies the new
 * assistant wizard consumes onto the browser views of
 * `types/org-assistant-wizard.ts` (assistant-sessions WU 9A, AS-13).
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json`
 * (origin/main 03c35ea, contractVersion 1, vendored under
 * `vendor/leadwright/`). The intent inside `skill check` and
 * `skill check-task result` is shipwright-skill-check's own `skill_intent.py`
 * object (SC c3eaeff): `purpose`, `capabilities[{id,name,text}]`,
 * `scenarios[{id,text}]`, `non_goals[{id,text}]`.
 *
 * Every projector returns null when a field the view needs is missing or of
 * the wrong type, so a drifted reply becomes 502 `leadwright_reply_invalid`,
 * never a half-filled view. Host paths in the replies (`skillDir`,
 * `resultPath`, `workDir`, `task.cwd`) are never projected: the browser gets
 * only what the wizard shows.
 */
import type { LeadwrightCliReply } from "../../core/leadwright-cli-client.js";
import type {
  AssistantCreatedView,
  CheckTaskCreatedView,
  CheckTaskResultView,
  IntentItemView,
  IntentView,
  SkillCheckView,
  WakeOptionView,
} from "../../types/org-assistant-wizard.js";

/** AS-13: purpose at most 80 words; CAP-n, SCN-n, NG-n at most five each. */
export const PURPOSE_MAX_WORDS = 80;
export const INTENT_ITEMS_MAX = 5;
const ITEM_TEXT_MAX = 400;
/** At most this many "what it changed" lines reach the browser. */
const MAX_CHANGED = 20;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Cuts to at most `max` words, marking the cut with an ellipsis. */
export function cutWords(text: string, max = PURPOSE_MAX_WORDS): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length <= max ? words.join(" ") : `${words.slice(0, max).join(" ")} …`;
}

/** One literal pattern per item kind (no RegExp built from a string). */
const ITEM_ID_RE: Record<"CAP" | "SCN" | "NG", RegExp> = {
  CAP: /^CAP-\d{1,4}$/,
  SCN: /^SCN-\d{1,4}$/,
  NG: /^NG-\d{1,4}$/,
};

function items(raw: unknown, prefix: "CAP" | "SCN" | "NG"): IntentItemView[] | null {
  if (!Array.isArray(raw)) return null;
  const idRe = ITEM_ID_RE[prefix];
  const out: IntentItemView[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !idRe.test(entry.id) || typeof entry.text !== "string") continue;
    // A capability is "name: text" in SC's own snapshot (skill_intent.py `snapshot`).
    const name = prefix === "CAP" && typeof entry.name === "string" && entry.name.trim() !== "" ? `${entry.name.trim()}: ` : "";
    out.push({ id: entry.id, text: `${name}${entry.text}`.slice(0, ITEM_TEXT_MAX) });
    if (out.length === INTENT_ITEMS_MAX) break;
  }
  return out;
}

/**
 * `lenient`: the synchronous check of a skill that has no intent written yet
 * may leave parts out; those read as empty instead of failing the whole check.
 */
export function intentView(raw: unknown, lenient = false): IntentView | null {
  if (!isRecord(raw)) return null;
  if (lenient) raw = { purpose: "", capabilities: [], scenarios: [], non_goals: [], ...raw };
  if (!isRecord(raw) || typeof raw.purpose !== "string") return null;
  const capabilities = items(raw.capabilities, "CAP");
  const scenarios = items(raw.scenarios, "SCN");
  const nonGoals = items(raw.non_goals, "NG");
  if (capabilities === null || scenarios === null || nonGoals === null) return null;
  return {
    purpose: cutWords(raw.purpose), capabilities, scenarios, nonGoals,
    ...(raw.source === "derived" || raw.source === "written" ? { source: raw.source } : {}),
    ...(typeof raw.confirmed === "boolean" ? { confirmed: raw.confirmed } : {}),
  };
}

/** `wake options --new` -> the picker's options, each exactly the `wake.event` it stores. */
export function wakeOptionsView(reply: LeadwrightCliReply): WakeOptionView[] | null {
  if (!Array.isArray(reply.options)) return null;
  const out: WakeOptionView[] = [];
  for (const option of reply.options) {
    if (!isRecord(option) || !isRecord(option.event) || typeof option.event.type !== "string" || typeof option.label !== "string") return null;
    const from = option.event.from;
    if (from !== undefined && typeof from !== "string") return null;
    const sourceStatus = typeof option.sourceStatus === "string" ? option.sourceStatus : null;
    out.push({ type: option.event.type, from: from ?? null, label: option.label, sourceStatus });
  }
  return out;
}

/** `skill check <id|folder>` -> the synchronous check result. */
export function skillCheckView(reply: LeadwrightCliReply): SkillCheckView | null {
  const intent = intentView(reply.intent, true);
  const control = reply.control;
  if (intent === null || typeof reply.skill !== "string" || typeof reply.durationMs !== "number" || !isRecord(control)) return null;
  if (typeof control.underControl !== "boolean" || typeof control.changedSinceControl !== "boolean") return null;
  return { skill: reply.skill, durationMs: reply.durationMs, intent, underControl: control.underControl, changedSinceControl: control.changedSinceControl };
}

export function checkTaskCreatedView(reply: LeadwrightCliReply): CheckTaskCreatedView | null {
  const { taskId, skill, assistant, snapshotDirectory } = reply;
  if (typeof snapshotDirectory !== "string" || !snapshotDirectory || snapshotDirectory.length > 4096 || /[\r\n\0]/.test(snapshotDirectory)) return null;
  if (typeof taskId !== "string" || typeof skill !== "string" || typeof assistant !== "string") return null;
  return { taskId, skill, assistant, snapshotDirectory };
}

export function checkTaskResultView(reply: LeadwrightCliReply): CheckTaskResultView | null {
  const { taskId, status } = reply;
  if (typeof taskId !== "string" || (status !== "pending" && status !== "done" && status !== "failed")) return null;
  const base: CheckTaskResultView = { taskId, status, intent: null, changed: [], skillCommit: null, resultProblem: false };
  if (status !== "done") return base;
  const result = reply.result;
  if (!isRecord(result)) return { ...base, resultProblem: true };
  const intent = intentView(result.intent);
  const changed = Array.isArray(result.changed) ? result.changed.filter((c): c is string => typeof c === "string").slice(0, MAX_CHANGED).map((c) => c.slice(0, ITEM_TEXT_MAX)) : null;
  const commit = typeof result.skillCommit === "string" ? result.skillCommit : null;
  if (changed === null) return { ...base, resultProblem: true };
  return { ...base, intent, changed, skillCommit: commit, resultProblem: intent === null };
}

export function assistantCreatedView(reply: LeadwrightCliReply): AssistantCreatedView | null {
  const { id, assistant } = reply;
  if (typeof id !== "string" || !isRecord(assistant)) return null;
  const { name, stage, status } = assistant;
  if (typeof name !== "string" || typeof status !== "string") return null;
  // Leadwright stores the default stage (watches) when the record names none.
  return { id, name, stage: typeof stage === "string" ? stage : "watches", status };
}
