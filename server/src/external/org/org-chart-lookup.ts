/*
 * external/org/org-chart-lookup.ts — per-assistant schedule + parent lookup
 * over Leadwright's state file `<leadsRoot>/leadwright.json`
 * (assistant-sessions WU B1; before B1 this read `org-chart.json`'s
 * `triggers.cron`).
 *
 * The cadence comes from the assistant's `wake`: a `{ schedule }` wake has
 * a cron; an `{ event }` wake has none, reported as its own reason
 * (`not_scheduled`) so a caller never shows an event-woken assistant as
 * "cadence unknown because something is broken".
 *
 * The file is read and validated through `core/leadwright-state-reader.ts`
 * (one mtime-cached read shared by every caller), so a composite roster
 * request costs one parse at most, and none when the file is unchanged.
 */

import type { openSync } from "node:fs";

import { readLeadwrightState, type LeadwrightState } from "../../core/leadwright-state-reader.js";
import { chartParent } from "./assistants-view.js";

export type LeadOrgInfoReason =
  | "leadwright_absent"
  | "leadwright_symlink"
  | "leadwright_invalid"
  | "lead_not_found"
  | "not_scheduled";

export type LeadOrgInfoResult =
  | { ok: true; cron: string; reportsTo: string | null }
  | { ok: false; reason: LeadOrgInfoReason };

type StateReadReason = "leadwright_absent" | "leadwright_symlink" | "leadwright_invalid";

function readState(
  leadsRoot: string,
  openSyncFn?: typeof openSync,
): { ok: true; state: LeadwrightState } | { ok: false; reason: StateReadReason } {
  const read = readLeadwrightState(leadsRoot, { openSync: openSyncFn });
  if (read.ok) return read;
  if (read.reason === "absent") return { ok: false, reason: "leadwright_absent" };
  if (read.reason === "symlink") return { ok: false, reason: "leadwright_symlink" };
  return { ok: false, reason: "leadwright_invalid" };
}

/** Looks up ONE assistant's schedule + `reports_to` in a validated state. */
function lookupLeadOrgInfo(state: LeadwrightState, leadId: string): LeadOrgInfoResult {
  const assistants = state.assistants ?? {};
  if (!Object.hasOwn(assistants, leadId)) return { ok: false, reason: "lead_not_found" };
  const assistant = assistants[leadId];
  if (!("schedule" in assistant.wake)) return { ok: false, reason: "not_scheduled" };
  return { ok: true, cron: assistant.wake.schedule, reportsTo: chartParent(state, assistant) };
}

export function readLeadOrgInfo(
  leadsRoot: string,
  leadId: string,
  /** Test seam for the O_NOFOLLOW open (e.g. to simulate ELOOP). */
  openSyncFn?: typeof openSync,
): LeadOrgInfoResult {
  const read = readState(leadsRoot, openSyncFn);
  if (!read.ok) return read;
  return lookupLeadOrgInfo(read.state, leadId);
}

export type LeadReportsTo = { resolved: true; parent: string | null } | { resolved: false };

/**
 * The assistant's DECLARED `reports_to`, whatever its wake, for audit
 * attribution (assistant-sessions WU B2). Unlike the chart (`chartParent`),
 * an archived parent is still named: the audit line records whom the
 * assistant reported to, not where the chart draws it. `resolved: false`
 * when the state cannot be read or the id is unknown — the caller records
 * that explicitly instead of a `null` that would read as "reports to the
 * operator".
 */
export function readLeadReportsTo(leadsRoot: string, leadId: string): LeadReportsTo {
  const read = readState(leadsRoot);
  if (!read.ok) return { resolved: false };
  const assistants = read.state.assistants ?? {};
  if (!Object.hasOwn(assistants, leadId)) return { resolved: false };
  return { resolved: true, parent: assistants[leadId].reports_to ?? null };
}

/** Lookup over a state the caller already read — one read per request. */
export function leadOrgInfoLookup(state: LeadwrightState): (leadId: string) => LeadOrgInfoResult {
  return (leadId: string) => lookupLeadOrgInfo(state, leadId);
}

/**
 * Reads the state ONCE and returns a lookup callback good for every
 * assistant — for a composite, multi-assistant read.
 */
export function readAllLeadOrgInfo(
  leadsRoot: string,
  openSyncFn?: typeof openSync,
): { ok: true; forLead: (leadId: string) => LeadOrgInfoResult } | { ok: false; reason: StateReadReason } {
  const read = readState(leadsRoot, openSyncFn);
  if (!read.ok) return read;
  return { ok: true, forLead: leadOrgInfoLookup(read.state) };
}
