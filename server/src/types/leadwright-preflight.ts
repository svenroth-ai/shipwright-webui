/*
 * leadwright-preflight.ts — hand-typed mirror of leadwright's published
 * setup-preflight transport contract (iterate-2026-09-07-leadwright-setup-
 * wizard, W14). Vendored source: server/src/vendor/leadwright/
 * preflight-{input,result}.schema.json, re-vendored from leadwright
 * origin/main 1eb60d0 (assistant-sessions WU B1; the input contract changed
 * in LW unit 0A2, e3a5917).
 *
 * Since LW 0A2 the input's `orgChart` and `charters` are accepted but
 * IGNORED (the assistants come from leadwright.json, an assistant has no
 * charter), and only `daemonConfig.webuiBaseUrl` is required. The
 * `PreflightLead` / `PreflightOrgChart` shapes below are therefore no longer
 * described by any vendored contract: they are the legacy lead wizard's own
 * proposal shape (verdict + commit, which WU B2 freezes and WU 14C
 * replaces), kept only so that wizard still compiles until then.
 *
 * CLAUDE.md rule 7 (ADR-080): no cross-package import — this is a verbatim
 * mirror kept in fidelity-test sync (leadwright-preflight.test.ts), same
 * posture as core/claim-record-lock.ts's relationship to
 * vendor/leadwright/claim-record-lock-contract.json.
 *
 * "Never compute a verdict here" (the card's own instruction): these types
 * describe the wire shape ONLY. No validation logic beyond the regexes a
 * caller needs to avoid submitting something leadwright will report as a
 * named finding anyway — leadwright's own `--stdin` zod gate remains the
 * sole judge of a proposal's correctness.
 */

export const PREFLIGHT_INPUT_CONTRACT_VERSION = 1;
export const PREFLIGHT_RESULT_CONTRACT_VERSION = 1;

/** Same pattern webui's own `_helpers.ts` LEAD_ID_RE uses — confirmed
 *  identical to leadwright's own lead-id/domain pattern by the fidelity
 *  test. One regex, reused for kebab-case validation everywhere. */
export const LEAD_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

/** allowed_skills entries: a leading '/' then kebab-case (the legacy
 *  wizard's own proposal rule; no longer part of a vendored contract). */
export const ALLOWED_SKILL_RE = /^\/[a-z0-9][a-z0-9-]*$/;

export const PREFLIGHT_INPUT_REQUIRED_FIELDS = ["daemonConfig"] as const;

/** Inputs the pre-flight accepts but ignores since LW 0A2. */
export const PREFLIGHT_INPUT_IGNORED_FIELDS = ["orgChart", "charters"] as const;

export const PREFLIGHT_RESULT_REQUIRED_FIELDS = ["ok", "findings"] as const;

export const PREFLIGHT_FINDING_REQUIRED_FIELDS = ["key", "layer", "satisfied", "message"] as const;

export type PreflightTriggerEventType = "answer_received" | "chat_session_ended";
export type PreflightModel = "fast" | "balanced" | "deep";

export interface PreflightLead {
  name: string;
  domain: string;
  reports_to: string | null;
  manages: string[];
  charter_path: string;
  learnings_path: string;
  triggers: { cron: string; on: PreflightTriggerEventType[] };
  max_concurrent_tasks: number;
  budget: { window: "rolling-7d"; usd: number | null; pause_at: number; hard_stop_at: number };
  projects: string[];
  allowed_skills: string[];
  allowed_tools: string[];
  escalation_target: string;
  model: PreflightModel;
  paused: boolean;
}

export interface PreflightOrgChart {
  version: 2;
  po: string;
  leads: Record<string, PreflightLead>;
}

export interface PreflightCharter {
  leadId: string;
  content: string;
}

export interface PreflightDaemonConfig {
  leadsRoot?: string;
  sdkSessionsPath?: string;
  webuiBaseUrl: string;
  leadProjectRoots?: Record<string, string>;
  leadActionIds?: Record<string, string>;
  pluginDirs?: string[];
  leadPluginDirs?: Record<string, string[]>;
  pollIntervalMs?: number;
  beatTimeoutMs?: number;
}

/** The full `--stdin` document — what the verdict/commit transport writes
 *  to the child's stdin, JSON-stringified. */
export interface PreflightStdinInput {
  /** The leadwright.json document the existing assistants are read from;
   *  validated by the pre-flight itself (a bad one is its own finding). */
  assistants?: unknown;
  /** Ignored by the pre-flight since LW 0A2; still sent by the legacy wizard. */
  orgChart: PreflightOrgChart;
  /** Ignored by the pre-flight since LW 0A2; still sent by the legacy wizard. */
  charters: PreflightCharter[];
  daemonConfig: PreflightDaemonConfig;
}

export type PreflightFindingLayer = "MUSS" | "KANN" | "advisory";

export interface PreflightFinding {
  key: string;
  layer: PreflightFindingLayer;
  satisfied: boolean;
  unverifiable?: boolean;
  message: string;
}

export interface PreflightResult {
  ok: boolean;
  findings: PreflightFinding[];
}
