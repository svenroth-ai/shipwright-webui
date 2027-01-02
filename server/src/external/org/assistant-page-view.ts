import { assistantSchedules } from "../../core/assistant-schedules.js";
import { setupSuggestions } from "../../core/setup-suggestions.js";
/*
 * external/org/assistant-page-view.ts — projects one assistant of
 * Leadwright's state file (read by `core/leadwright-state-reader.ts`, WU B1)
 * onto the assistant page's view (assistant-sessions WU 14B, AS-9).
 *
 * Same chart rules as `assistants-view.ts`: `reports_to` goes through
 * `chartParent` (an archived or unknown parent reads as the operator) and
 * `manages` is derived from the other non-archived records, never stored.
 * "What it finished" = the outputs of this assistant whose status is
 * `approved` or `rejected`, newest first, capped at the newest
 * `FINISHED_MAX` with the total beside them (WU 14D: every Approve adds one,
 * so the page never ships an unbounded list); drafts and proposed outputs are
 * still open, so they belong to "Waiting for you" (WU 14D), not here.
 */

import { learningFocus } from "../../core/learning-focus.js";
import type { LeadwrightAssistant, LeadwrightState } from "../../core/leadwright-state-reader.js";
import type { AssistantOutputView, AssistantPageView, AssistantRefView, AssistantWakeView } from "../../types/org-assistant.js";
import { allAssistants, chartAssistants, chartParent, ORG_ROOT } from "./assistants-view.js";
import { approvedInARow } from "./trust-run.js";

function ref(state: LeadwrightState, id: string): AssistantRefView {
  const assistants = allAssistants(state);
  return { id, name: Object.hasOwn(assistants, id) ? assistants[id].name : id };
}

function wakeView(state: LeadwrightState, a: LeadwrightAssistant): AssistantWakeView {
  const wake = a.wake as { schedule?: unknown; event?: { type?: unknown; from?: unknown } };
  if (typeof wake.schedule === "string") return { schedule: wake.schedule, event: null, from: null };
  const type = typeof wake.event?.type === "string" ? wake.event.type : null;
  const from = typeof wake.event?.from === "string" ? ref(state, wake.event.from) : null;
  return { schedule: null, event: type, from };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function budgetView(a: LeadwrightAssistant): Pick<AssistantPageView, "budgetUsd" | "budgetModel" | "learningModel"> {
  const budget = a.budget as { usd?: unknown; launch_model?: unknown; learning_model?: unknown } | undefined;
  const usd = budget?.usd;
  return {
    budgetUsd: typeof usd === "number" && Number.isFinite(usd) ? usd : null,
    ...(typeof budget?.launch_model === "string" ? { budgetModel: budget.launch_model } : {}),
    ...(typeof budget?.learning_model === "string" ? { learningModel: budget.learning_model } : {}),
  };
}

/** `trustApprovals[approver]` of an assistant record: the operator's "Trust its approvals" switch for that approver. */
function trustFlag(a: LeadwrightAssistant, approver: string, field: "trustApprovals" | "trustRejections" = "trustApprovals"): boolean {
  const trust = a[field];
  return typeof trust === "object" && trust !== null && Object.hasOwn(trust, approver) && (trust as Record<string, unknown>)[approver] === true;
}

/** At most this many finished outputs travel to the page (the More dialog says when there are more). */
export const FINISHED_MAX = 100;

/** Approved and rejected outputs of `id`, newest first (ties: id, for a stable order). */
export function finishedOutputs(state: LeadwrightState, id: string): AssistantOutputView[] {
  const done: Array<AssistantOutputView & { t: number }> = [];
  for (const [outputId, o] of Object.entries(state.outputs ?? {})) {
    if (o.assistant !== id || (o.status !== "approved" && o.status !== "rejected")) continue;
    done.push({ id: outputId, name: o.name, ref: o.ref ?? null, status: o.status, at: o.at, reason: o.reason ?? null, t: Date.parse(o.at) });
  }
  done.sort((x, y) => y.t - x.t || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return done.map(({ t: _t, ...view }) => view);
}

/** The page view of `id`, or null when it is not a non-archived assistant. */
export function toAssistantPageView(state: LeadwrightState, id: string): AssistantPageView | null {
  const assistants = allAssistants(state);
  if (!Object.hasOwn(assistants, id)) return null;
  const a = assistants[id];
  if (a.status === "archived") return null;
  const parent = chartParent(state, a);
  const manages = chartAssistants(state)
    .filter(([, other]) => chartParent(state, other) === id)
    .map(([otherId, other]) => ({ id: otherId, name: other.name }))
    .sort((x, y) => (x.id < y.id ? -1 : 1));
  const approver = a.approver === undefined || a.approver === ORG_ROOT ? null : ref(state, a.approver);
  const stage = a.stage ?? "watches";
  const finished = state.outputsInvalid === undefined ? finishedOutputs(state, id) : [];
  return {
    id,
    rev: a.rev,
    name: a.name,
    skill: a.skill,
    ...(a.skill === "leadwright-observer" && a.watcherFocus !== undefined && state.localObservers?.[id] !== true ? { bundledObserver: true } : {}),
    ...(setupSuggestions(a.setupSuggestions)?{setupSuggestions:setupSuggestions(a.setupSuggestions)}:{}),
    ...(learningFocus(a.learningFocus) ? { learningFocus: learningFocus(a.learningFocus) } : {}),
    ...(typeof a.watcherFocus === "string" ? { watcherFocus: a.watcherFocus } : {}),
    reportsTo: parent === null ? null : ref(state, parent),
    manages,
    stage,
    status: a.status === "inactive" ? "inactive" : "active",
    wake: wakeView(state, a),
    ...(assistantSchedules(a.schedules)?{schedules:assistantSchedules(a.schedules)}:{}),
    output: a.output.name,
    approver,
    trustsApprover: approver !== null && trustFlag(a, approver.id),
    ...(approver === null ? {} : { trustsRejections: trustFlag(a, approver.id, "trustRejections") }),
    approvedInARow: stage === "proposes" && state.itemsInvalid === undefined ? approvedInARow(state.items ?? {}, id) : null,
    readRoots: stringList(a.readRoots),
    ...(Array.isArray(a.protectedReadRoots) ? { protectedReadRoots: stringList(a.protectedReadRoots) } : {}),
    writeRoots: stringList(a.writeRoots),
    ...budgetView(a),
    finished: finished.slice(0, FINISHED_MAX),
    finishedTotal: finished.length,
    finishedError: state.outputsInvalid ?? null,
  };
}
