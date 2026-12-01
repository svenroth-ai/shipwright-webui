/*
 * routes/org-assistant.ts — the assistant page's reads (assistant-sessions
 * WU 14B, AS-9). Registered by `routes/org.ts`, so the host allowlist and
 * the org write guard in front of `/api/org/*` apply unchanged.
 *
 *   GET /api/org/leads/:leadId/page
 *     The page view from Leadwright's state file through WU B1's reader
 *     (`toAssistantPageView`). No CLI call.
 *   GET /api/org/leads/:leadId/skill
 *     `leadwright skill show <id>` -> `{ skill, text }` (the SKILL.md text,
 *     resolved by Leadwright inside its skillRoots, capped at 128 KiB). The
 *     absolute `skillMdPath` of the reply is never passed to the browser.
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
 * Contract consumed: Leadwright `lib/leadwright-cli-contract.ts` +
 * `lib/leadwright-cli-contract-skill.ts` (origin/main a846823, units 0B and
 * 8), contractVersion 1, through WU B2's one client
 * (`core/leadwright-cli-client.ts`). Both commands are reads: no operator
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
import { leadwrightCliHttp, runLeadwrightCli, type LeadwrightCliOutcome, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import { toAssistantPageView } from "../external/org/assistant-page-view.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import type { AssistantControlView, AssistantSkillView } from "../types/org-assistant.js";

export interface AssistantPageRouteDeps {
  leadsRoot: string;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** The configured Leadwright checkout; unset: the two CLI reads answer 503. */
  leadwrightCheckoutRoot?: string;
  /** Test seam: the CLI client call. */
  runCli?: typeof runLeadwrightCli;
}

const REASON_SLUG = /^[a-z0-9-]{1,64}$/;

export type CliRead<T> = { ok: true; value: T } | { ok: false; response: Response };

async function cliRead<T>(
  c: Context,
  deps: AssistantPageRouteDeps,
  args: string[],
  pick: (reply: LeadwrightCliReply) => T | null,
): Promise<CliRead<T>> {
  const run = deps.runCli ?? runLeadwrightCli;
  return answerCliOutcome(c, await run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot }), args, pick);
}

/**
 * The browser's answer to one CLI call `<group> <sub> <id> ...`: a refusal as
 * its status, error code and slug reason only (the message stays in the
 * server log); a success only when the reply names that command and id and
 * `pick` finds its fields (502 `leadwright_reply_invalid` otherwise). Shared
 * with WU 10's learnings routes (`org-learnings.ts`).
 */
export function answerCliOutcome<T>(
  c: Context,
  outcome: LeadwrightCliOutcome,
  args: string[],
  pick: (reply: LeadwrightCliReply) => T | null,
): CliRead<T> {
  if (outcome.kind !== "ok") {
    const http = leadwrightCliHttp(outcome);
    const rawReason = outcome.kind === "refused" ? outcome.reply.error?.reason : undefined;
    // Leadwright's reasons are slugs; anything else (a path, a sentence) stays server-side.
    const reason = typeof rawReason === "string" && REASON_SLUG.test(rawReason) ? rawReason : undefined;
    if (outcome.kind === "refused") console.warn(`[org-assistant] leadwright ${args.slice(0, 2).join(" ")} refused: ${String(outcome.reply.error?.message ?? "").slice(0, 300)}`);
    const body = { error: http.body.error, ...(typeof reason === "string" ? { reason } : {}) };
    return { ok: false, response: c.json(body, http.status) };
  }
  const command = `${args[0]} ${args[1]}`;
  const sameTarget = outcome.reply.command === command && outcome.reply.id === args[2];
  const value = sameTarget ? pick(outcome.reply) : null;
  if (value === null) {
    console.warn(`[org-assistant] leadwright ${command} gave an unexpected reply`);
    return { ok: false, response: c.json({ error: "leadwright_reply_invalid" }, 502) };
  }
  return { ok: true, value };
}

function pickSkill(reply: LeadwrightCliReply): AssistantSkillView | null {
  return typeof reply.skill === "string" && typeof reply.text === "string" ? { skill: reply.skill, text: reply.text } : null;
}

function pickControl(reply: LeadwrightCliReply): AssistantControlView | null {
  const { underControl, changedSinceControl } = reply;
  if (typeof underControl !== "boolean" || typeof changedSinceControl !== "boolean") return null;
  return { underControl, changedSinceControl };
}

export function registerAssistantPageRoutes(app: Hono, deps: AssistantPageRouteDeps): void {
  const gateDeps = { leadsRoot: deps.leadsRoot };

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

  app.get("/api/org/leads/:leadId/skill", async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, gateDeps);
    if (!gate.ok) return gate.response;
    const read = await cliRead(c, deps, ["skill", "show", id], pickSkill);
    return read.ok ? c.json(read.value, 200) : read.response;
  });

  app.get("/api/org/leads/:leadId/control-status", async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, gateDeps);
    if (!gate.ok) return gate.response;
    const read = await cliRead(c, deps, ["skill", "control-status", id], pickControl);
    return read.ok ? c.json(read.value, 200) : read.response;
  });
}
