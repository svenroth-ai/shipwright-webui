/*
 * routes/org-inventory-composite.ts — builds the `GET /api/org/inventory`
 * response body (iterate-2026-09-08-lead-inventory-page). One roster-wide
 * composite, mirroring `org-threads-composite.ts` exactly: one
 * `leadwright.json` read for every assistant (done by the caller, `routes/
 * org.ts`), `audit.jsonl` read once per lead (not once per beat), beats
 * bounded to a 48h server-side window instead of a lead's whole register
 * history (Internal Plan Review finding #3 — an unbounded read scales with
 * a lead's entire lifetime register plus every one of those beats'
 * `steps.jsonl`).
 *
 * A per-figure read failure degrades that figure ALONE — `{status:
 * "unreadable"}` for one beat's steps, `{status:"unknown"}` for the whole
 * lead's audit lookup, `{measured:false}` for the authority panel — never
 * collapsed into a false-positive "clear" and never failing the whole lead
 * or the whole roster response.
 *
 * Authority panel: retired in assistant-sessions WU B1. It showed the four
 * authority bands of a lead's charter.md; an assistant has a skill, not a
 * charter (LW 0B), and FR-04.13's bands are superseded (brief 1a). The wire
 * field stays (the panel renders `measured: false` with this reason) until
 * the assistant page (WU 14B) replaces the panel.
 */

import { registerEntriesGuarded } from "../external/org/beat-register-health.js";
import type { LstatFn } from "../external/org/beat-register.js";
import { readBeatEffectAuditCore, type BeatEffectAuditDeps } from "../external/org/beat-effect-audit-read.js";
import { readBeatStepsCore, type BeatStepsReadDeps } from "../external/org/beat-steps-read.js";
import type {
  AuthorityPanelView,
  BeatInventoryView,
  LeadInventoryEntry,
  LeadInventoryResponse,
} from "../types/org-inventory.js";

const WINDOW_MS = 48 * 60 * 60 * 1000;

export const AUTHORITY_RETIRED: AuthorityPanelView = {
  measured: false,
  reason: "an assistant has a skill instead of a charter, so there are no authority bands to show",
};

export interface OrgInventoryBuildDeps extends BeatEffectAuditDeps, BeatStepsReadDeps {
  leadsRoot: string;
  lstatSync?: LstatFn;
  now?: () => Date;
}

function parsedOrInfinity(startedAt: string): number {
  const ms = Date.parse(startedAt);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/** One lead's inventory entry — the whole roster-wide composite is just this
 *  called once per chart lead (see `buildOrgInventory` below). */
export function buildLeadInventoryEntry(
  deps: OrgInventoryBuildDeps,
  leadId: string,
): LeadInventoryEntry {
  const now = deps.now ?? (() => new Date());
  const windowStartMs = now().getTime() - WINDOW_MS;

  const registerRead = registerEntriesGuarded(deps, leadId);
  if (!registerRead.ok) {
    // A genuine read failure (corrupt JSON, invalid leadId, symlink,
    // containment breach) is NOT the same as "this lead has never had a
    // beat" — collapsing the two was Stage-2 code review's high/correctness
    // finding: it rendered exactly the false-positive "clear" this iterate
    // exists to eliminate elsewhere. `register:{status:"unreadable"}` lets
    // the client render a distinct "beat history unavailable" state instead
    // of the affirmative "No beats yet" empty state.
    return {
      leadId,
      totalBeatsInRegister: 0,
      beats: [],
      register: { status: "unreadable" },
      authority: AUTHORITY_RETIRED,
    };
  }
  const allEntries = registerRead.entries;
  const totalBeatsInRegister = allEntries.length;

  // Bounded window: an unparseable `startedAt` VALUE is INCLUDED rather
  // than dropped (fail toward showing more, never toward hiding data —
  // Internal Plan Review finding #8 / AC-7). The register schema always
  // carries `startedAt` as a string field (`BeatRegisterEntryView`) — what
  // can go wrong is the CONTENT of that string, not its presence.
  const boundedEntries = allEntries
    .filter((e) => {
      const ms = Date.parse(e.startedAt);
      return !Number.isFinite(ms) || ms >= windowStartMs;
    })
    .slice()
    .sort((a, b) => parsedOrInfinity(a.startedAt) - parsedOrInfinity(b.startedAt));

  const auditResult = readBeatEffectAuditCore(deps, leadId);

  const beats: BeatInventoryView[] = boundedEntries.map((entry) => {
    const steps = readBeatStepsCore(deps, leadId, entry.beatId);
    // Checks `unclaimedBeatIds.has(...)` BEFORE `auditResult.status`, not
    // the other way round, so a beat already CONFIRMED to carry an
    // unclaimed effect is never downgraded to a merely uncertain state
    // (code review, Stage 2/medium: "found" is monotone). External code
    // review correction: `readBeatEffectAuditCore`'s single-scan design is
    // one atomic read — it either fully succeeds (`unclaimedBeatIds`
    // complete) or fully fails (`unknown`, `unclaimedBeatIds` empty by
    // construction), so there is no genuine mid-scan partial-failure state
    // to protect against TODAY. This ordering is what would keep any
    // future "found" entries monotone if the reader ever did support a
    // partial/incremental result — not a live bug fix.
    const unclaimedEffect: BeatInventoryView["unclaimedEffect"] = auditResult.unclaimedBeatIds.has(entry.beatId)
      ? { status: "found" }
      : { status: auditResult.status === "unknown" ? "unknown" : "clear" };
    return {
      beatId: entry.beatId,
      startedAt: entry.startedAt,
      closedAt: entry.closedAt,
      steps,
      unclaimedEffect,
    };
  });

  return { leadId, totalBeatsInRegister, beats, register: { status: "ok" }, authority: AUTHORITY_RETIRED };
}

/** Every chart lead's inventory, keyed by leadId — one entry per lead,
 *  always (mirrors `buildOrgThreads`). */
export function buildOrgInventory(deps: OrgInventoryBuildDeps, leadIds: string[]): LeadInventoryResponse {
  const out: LeadInventoryResponse = {};
  for (const leadId of leadIds) {
    out[leadId] = buildLeadInventoryEntry(deps, leadId);
  }
  return out;
}
