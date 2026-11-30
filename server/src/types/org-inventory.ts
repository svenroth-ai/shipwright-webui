/*
 * types/org-inventory.ts — wire shapes for `GET /api/org/inventory`
 * (iterate-2026-09-08-lead-inventory-page). New file rather than an edit to
 * `types/org.ts` (already at its 300-line convention ceiling) — same reason
 * `org-schema-sync.test.ts`'s sibling files stay split by route family.
 *
 * Client-side mirrors live in `client/src/lib/leadInventoryApi.ts` (CLAUDE.md
 * rule 7 — verbatim copy, no cross-package import).
 */

import type { BeatStep } from "./leadwright-beat-step.js";

/** One of the four charter authority bands. Kept for the wire shape only:
 *  since assistant-sessions WU B1 the server never reports `measured: true`
 *  (the charter is dropped, FR-04.13 superseded — see `AUTHORITY_RETIRED`
 *  in `routes/org-inventory-composite.ts`). */
export interface AuthorityBandView {
  id: "bugfix" | "maintenance" | "feature" | "architecture";
  name: string;
  declared: boolean;
  /** The heading section's own prose, or `null` if not declared / the section is empty. */
  text: string | null;
}

export type CharterAuthorityResult =
  | { measured: true; bands: AuthorityBandView[]; declaredCount: number }
  | { measured: false; reason: string };

export type StepsView =
  | { status: "ok"; steps: BeatStep[]; unreadableLines: number }
  | { status: "unreadable" };

/** `"clear"` = the audit lookup ran and found nothing for this beat;
 *  `"found"` = a `beat_effect_not_claimed` entry names this beat;
 *  `"unknown"` = the audit lookup itself degraded (a genuine read failure,
 *  AC-9) — NEVER collapsed into `"clear"`. `"found"` always wins outright
 *  over `"unknown"`, even from a scan that later failed. */
export type UnclaimedEffectView = { status: "clear" | "found" | "unknown" };

/** `"ok"` = the register file was read (present-and-valid, or legitimately
 *  absent — a lead that has simply never run); `"unreadable"` = a genuine
 *  read failure (corrupt JSON, invalid leadId, symlink, containment
 *  breach) — NEVER collapsed into "zero beats" (code review, Stage 2:
 *  that collapse read exactly like a lead that has never had a beat). */
export type RegisterView = { status: "ok" | "unreadable" };

export interface BeatInventoryView {
  beatId: string;
  /** The register's own `startedAt` (always a string field — but its VALUE
   *  may be unparseable; see `beats` below). */
  startedAt: string;
  closedAt: string | null;
  steps: StepsView;
  unclaimedEffect: UnclaimedEffectView;
}

/** Verbatim alias of the AuthorityPanel's shape. */
export type AuthorityPanelView = CharterAuthorityResult;

export interface LeadInventoryEntry {
  leadId: string;
  /** Cheap `entries.length` over the full register — lets the client tell
   *  "never had a beat" apart from "has history, none in this window"
   *  (AC-8). */
  totalBeatsInRegister: number;
  /** Server-side bounded to `startedAt >= now - 48h` (an unparseable
   *  `startedAt` value is INCLUDED, never dropped); ordered `startedAt`
   *  ascending (AC-11). The client narrows further to the exact "last
   *  night" window. */
  beats: BeatInventoryView[];
  register: RegisterView;
  authority: AuthorityPanelView;
}

export type LeadInventoryResponse = Record<string, LeadInventoryEntry>;
