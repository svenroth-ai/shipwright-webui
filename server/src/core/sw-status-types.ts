/* The shapes of `sw status --json`, as far as the WebUI reads them (checked by core/sw-status-parse.ts). */
export interface SwChange {
  id: string;
  intent: string | null;
  next_step: string | null;
  reason: string | null;
  stop: string | null;
  open_decisions: string[] | null;
  delivery: { status: string; date: string | null; revision: string | null } | null;
  unavailable: string | null;
}

export interface SwCampaignMember {
  id: string;
  intent: string;
  depends_on: string[];
  state: "delivered" | "under way" | "waits" | "can start now";
  /** The predecessors not yet on main; an older export names none. */
  missing_predecessors?: string[];
  /** Why the member stands: its stop, or "Without a worktree" for a change that only has a branch. */
  reason?: string | null;
  stop: string | null;
  unavailable: string | null;
}

export interface SwCampaign {
  id: string;
  reason: string | null;
  /** Whether a `sw campaign` run holds it; null when that cannot be told, absent from an older core. */
  run_active?: boolean | null;
  changes: SwCampaignMember[];
}

export interface SwStatus {
  schema_version: number;
  changes: SwChange[];
  /** Fixed identifiers of what the core can do (core/sw-capabilities.ts); absent from an older core. */
  capabilities?: unknown;
  /** Open triage findings and unreadable records; checked entry by entry (core/sw-triage.ts). */
  open_findings?: unknown[];
  /** The day `due` was computed. */
  findings_evaluated_on?: string;
  campaigns?: SwCampaign[];
}
