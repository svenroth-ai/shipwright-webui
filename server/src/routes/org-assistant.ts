/*
 * routes/org-assistant.ts — the assistant page's reads (assistant-sessions
 * WU 14B, AS-9). Registered by `routes/org.ts`, so the host allowlist and
 * the org write guard in front of `/api/org/*` apply unchanged.
 *
 *   GET /api/org/leads/:leadId/page
 *     The page view from Leadwright's state file through WU B1's reader
 *     (`toAssistantPageView`). No CLI call.
 *   GET /api/org/leads/:leadId/skill
 *     `leadwright skill show <id>` -> `{ skill, text, hash }` (the SKILL.md text,
 *     resolved by Leadwright inside its skillRoots, capped at 128 KiB). The
 *     absolute `skillMdPath` of the reply is never passed to the browser.
 *   GET /api/org/leads/:leadId/skill-overview
 *     `leadwright skill overview <id>` -> bounded intent and baseline presence.
 *   GET /api/org/leads/:leadId/control-status
 *     `leadwright skill control-status <id>` -> `{ underControl,
 *     changedSinceControl }` (decision 7: a hint, never a block). The CLI's
 *     `lines` and `skillDir` are not forwarded (they name host paths the
 *     operator never chose). The page's `readRoots` / `writeRoots` ARE shown
 *     on purpose: they are the wizard setting the operator chose.
 *
 * Same `/api/org/leads/:leadId/*` family as the learnings and audit reads,
 * so an assistant id can never collide with a later collection route.
 *
 * The CLI reads sit behind `org-cli-read-gate.ts` (WU 14A, from the 14B
 * doubt review): a cross-site or same-site request is refused before any
 * process starts, one run per (command, id) is shared by concurrent callers,
 * and past a small global cap the answer is 429 `leadwright_busy`.
 *
 * Contract consumed: Leadwright `lib/leadwright-cli-contract.ts` +
 * `lib/leadwright-cli-contract-skill.ts` (origin/main a846823, units 0B and
 * 8), contractVersion 1, through WU B2's one client
 * (`core/leadwright-cli-client.ts`). The commands are reads: no operator
 * secret, so no operator-route guard. Every route first passes
 * `requireChartLead` (400 on a malformed id, 403 for an id that is not a
 * non-archived assistant, the reader's own failure otherwise), so the CLI
 * never sees an id that could read as an option. A reply is believed only
 * when it names the command that was run and carries the fields used;
 * anything else is 502 `leadwright_reply_invalid`. A refusal reaches the
 * browser as its status, error code and Leadwright's `error.reason` only:
 * the CLI's free-text message can name host paths, so it stays in the
 * server log.
 */

import type { Context, Hono } from "hono";

import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { runLeadwrightCli, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { answerCliOutcome, type CliRead } from "../core/leadwright-cli-answer.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import { toAssistantPageView } from "../external/org/assistant-page-view.js";
import { INTENT_ITEMS_MAX, intentView } from "../external/org/assistant-wizard-views.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { cliReadKey, cliReadSiteGuard, createCliReadLimiter, type CliReadLimiter } from "./org-cli-read-gate.js";
import type { AssistantControlView, AssistantSkillOverviewView, AssistantSkillView } from "../types/org-assistant.js";

export interface AssistantPageRouteDeps {
  leadsRoot: string;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** The configured Leadwright checkout; unset: the CLI reads answer 503. */
  leadwrightCheckoutRoot?: string;
  /** Test seam: the CLI client call. */
  runCli?: typeof runLeadwrightCli;
  /** Shared with the other org routes that read through the CLI (`org.ts` builds one); default: its own. */
  cliReads?: CliReadLimiter;
}

export interface CliReadDeps {
  leadsRoot: string;
  leadwrightCheckoutRoot?: string;
  runCli?: typeof runLeadwrightCli;
  cliReads: CliReadLimiter;
}

/** One CLI read through the limiter; maps every failure to the browser's answer. Exported for WU 14A's restore preview. */
export async function cliRead<T>(
  c: Context,
  deps: CliReadDeps,
  args: string[],
  pick: (reply: LeadwrightCliReply) => T | null,
): Promise<CliRead<T>> {
  const run = deps.runCli ?? runLeadwrightCli;
  const slot = await deps.cliReads.run(cliReadKey(args), () => run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot }));
  if (!slot.ok) return { ok: false, response: c.json({ error: "leadwright_busy", retryable: true }, 429) };
  return answerCliOutcome(c, slot.value, args, pick, { tag: "org-cli-read" });
}

/** The reply must be for the skill the state file names for this assistant (WU 9B, from the 14B review). */
function pickSkill(expected: string | undefined): (reply: LeadwrightCliReply) => AssistantSkillView | null {
  return (reply) => {
    if (typeof reply.skill !== "string" || reply.skill !== expected || typeof reply.text !== "string") return null;
    // An older Leadwright names no hash: the file can still be read, only not saved (FR-01.81).
    const hash = typeof reply.hash === "string" && /^[0-9a-f]{64}$/.test(reply.hash) ? reply.hash : null;
    return { skill: reply.skill, text: reply.text, hash };
  };
}

function pickControl(reply: LeadwrightCliReply): AssistantControlView | null {
  const { underControl, changedSinceControl } = reply;
  if (typeof underControl !== "boolean" || typeof changedSinceControl !== "boolean") return null;
  return { underControl, changedSinceControl };
}

export function registerAssistantPageRoutes(app: Hono, deps: AssistantPageRouteDeps): void {
  // The chart-membership gate reads leadwright.json through the same (injectable) open as the page read.
  const gateDeps = { leadsRoot: deps.leadsRoot, openSync: deps.openSync };
  const readDeps: CliReadDeps = { ...deps, cliReads: deps.cliReads ?? createCliReadLimiter() };

  app.get("/api/org/leads/:leadId/page", async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, gateDeps);
    if (!gate.ok) return gate.response;
    const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!read.ok) {
      const failure = stateFailureResponse(read);
      return c.json(failure.body, failure.status);
    }
    const view = toAssistantPageView(read.state, id);
    if (view === null) return c.json({ error: "unknown_lead", detail: "leadId is not a chart entry" }, 403);
    return c.json(view, 200);
  });

  app.get("/api/org/leads/:leadId/skill", cliReadSiteGuard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, gateDeps);
    if (!gate.ok) return gate.response;
    const state = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    const expected = state.ok ? (state.state.assistants ?? {})[id]?.skill : undefined;
    const read = await cliRead(c, readDeps, ["skill", "show", id], pickSkill(expected));
    return read.ok ? c.json(read.value, 200) : read.response;
  });

  app.get("/api/org/leads/:leadId/skill-overview", cliReadSiteGuard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, gateDeps);
    if (!gate.ok) return gate.response;
    const state = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!state.ok) {
      const failure = stateFailureResponse(state);
      return c.json(failure.body, failure.status);
    }
    const expected = state.state.assistants?.[id]?.skill;
    const read = await cliRead<AssistantSkillOverviewView>(c, readDeps, ["skill", "overview", id], (reply) => {
      const { skill, baseline } = reply;
      const raw = reply.intent;
      const intent = intentView(raw, true);
      if (reply.command !== "skill overview" || typeof skill !== "string" || skill !== expected || !intent ||
          (baseline !== "present" && baseline !== "absent" && baseline !== "unknown")) return null;
      const capabilities = (raw as { capabilities?: unknown }).capabilities;
      return { skill, intent, baseline, capabilitiesExcerpt: Array.isArray(capabilities) && capabilities.length > INTENT_ITEMS_MAX };
    });
    if (!read.ok) return read.response;
    const latest = requireChartLead(c, id, gateDeps);
    if (!latest.ok) return latest.response;
    const current = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!current.ok) {
      const failure = stateFailureResponse(current);
      return c.json(failure.body, failure.status);
    }
    if (current.state.assistants?.[id]?.skill !== expected) return c.json({ error: "assistant_skill_changed" }, 409);
    return c.json(read.value, 200, { "Cache-Control": "no-store" });
  });

  app.get("/api/org/leads/:leadId/control-status", cliReadSiteGuard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, gateDeps);
    if (!gate.ok) return gate.response;
    const expected = c.req.query("skill");
    if (expected !== undefined) {
      const state = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
      if (!state.ok) {
        const failure = stateFailureResponse(state);
        return c.json(failure.body, failure.status);
      }
      if (state.state.assistants?.[id]?.skill !== expected) return c.json({ error: "assistant_skill_changed" }, 409);
    }
    const read = await cliRead(c, readDeps, ["skill", "control-status", id],
      (reply) => expected === undefined || reply.skill === expected ? pickControl(reply) : null);
    return read.ok ? c.json(read.value, 200, { "Cache-Control": "no-store" }) : read.response;
  });
}
