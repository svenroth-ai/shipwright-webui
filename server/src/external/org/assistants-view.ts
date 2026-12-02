/*
 * external/org/assistants-view.ts — projects Leadwright's state file
 * (`<leadsRoot>/leadwright.json`, read and validated by
 * `core/leadwright-state-reader.ts`) onto the org-chart view every existing
 * org route and page renders from (assistant-sessions WU B1).
 *
 * Mapping (brief section 1a):
 *   - the record key is the id AND the `domain` (a lead's domain was its id;
 *     an assistant keeps that, so board claim filters keep working);
 *   - `manages` is derived from every other record's `reports_to`, never
 *     stored (brief 1.2);
 *   - `skill` replaces `charter_path` (the charter is dropped, LW 0B);
 *   - `stage` defaults to `watches` when absent (the schema's default);
 *   - `archived` assistants are gone from the org chart (brief 1.7) — they
 *     are left out of the view and of every `manages` list; an assistant
 *     whose parent is archived reports to the operator in the view;
 *   - `wake` (WU 14A) names the schedule or the event type, and for an
 *     `output_approved` event the assistant it waits for (`from`, an id).
 */

import type { LeadwrightAssistant, LeadwrightState, LeadwrightStateFailure } from "../../core/leadwright-state-reader.js";
import type { OrgChartLeadView, OrgChartView, OrgChartWakeView } from "../../types/org.js";

/** The operator, as the org chart's root — Leadwright's approver literal. */
export const ORG_ROOT = "you";

/** Every assistant record, archived ones included. */
export function allAssistants(state: LeadwrightState): Record<string, LeadwrightAssistant> {
  return state.assistants ?? {};
}

/** The non-archived assistants, the ones that appear on the org chart. */
export function chartAssistants(state: LeadwrightState): Array<[string, LeadwrightAssistant]> {
  return Object.entries(allAssistants(state)).filter(([, a]) => a.status !== "archived");
}

/**
 * The parent an assistant reports to as the chart draws it: its `reports_to`
 * when that names a non-archived assistant, else `null` (the operator). An
 * archived or unknown parent would point at a node the chart never draws, so
 * the child hangs off the operator instead (plan review). Every projection of
 * `reports_to` (chart, roster, audit, staleness) uses this one rule.
 */
export function chartParent(state: LeadwrightState, a: LeadwrightAssistant): string | null {
  const parent = a.reports_to;
  if (!parent) return null;
  const assistants = allAssistants(state);
  return Object.hasOwn(assistants, parent) && assistants[parent].status !== "archived" ? parent : null;
}

/** The wake as the chart shows it; anything unexpected reads as no wake at all. */
export function chartWake(a: LeadwrightAssistant): OrgChartWakeView {
  const wake = a.wake as { schedule?: unknown; event?: { type?: unknown; from?: unknown } } | undefined;
  if (typeof wake?.schedule === "string") return { schedule: wake.schedule, event: null, from: null };
  const event = typeof wake?.event?.type === "string" ? wake.event.type : null;
  const from = typeof wake?.event?.from === "string" ? wake.event.from : null;
  return { schedule: null, event, from };
}

export function toOrgChartView(state: LeadwrightState): OrgChartView {
  const onChart = chartAssistants(state);
  const parentOf = (a: LeadwrightAssistant): string | null => chartParent(state, a);
  const manages = new Map<string, string[]>();
  for (const [id, a] of onChart) {
    const parent = parentOf(a);
    if (parent) manages.set(parent, [...(manages.get(parent) ?? []), id]);
  }
  const leads: Record<string, OrgChartLeadView> = {};
  for (const [id, a] of onChart) {
    leads[id] = {
      domain: id,
      name: a.name,
      reports_to: parentOf(a),
      manages: (manages.get(id) ?? []).sort(),
      skill: a.skill,
      stage: a.stage ?? "watches",
      // archived is filtered above, so only the two chart statuses remain.
      status: a.status === "inactive" ? "inactive" : "active",
      output: a.output.name,
      wake: chartWake(a),
    };
  }
  return { version: state.schemaVersion, po: ORG_ROOT, leads };
}

export type StateFailureResponse = {
  status: 403 | 404 | 500 | 502;
  body: { error: string; detail?: string };
};

/**
 * One HTTP mapping for every reader failure. 404 `leadwright_absent` is the
 * ONLY presence signal: the client hides every Leadwright surface on it and
 * on nothing else (a 5xx or 403 is "broken", shown with its error).
 */
export function stateFailureResponse(failure: LeadwrightStateFailure): StateFailureResponse {
  switch (failure.reason) {
    case "absent":
      return { status: 404, body: { error: "leadwright_absent" } };
    case "symlink":
      return { status: 403, body: { error: "symlink_forbidden" } };
    case "empty":
      return { status: 502, body: { error: "leadwright_state_invalid", detail: "leadwright.json is empty (a lost write)" } };
    case "invalid":
      return { status: 502, body: { error: "leadwright_state_invalid", detail: failure.detail } };
    case "unsupported_version":
      return { status: 502, body: { error: "leadwright_state_unsupported_version", detail: failure.detail } };
    case "read_failed":
      return { status: 500, body: { error: "leadwright_state_read_failed", detail: failure.detail } };
  }
}
