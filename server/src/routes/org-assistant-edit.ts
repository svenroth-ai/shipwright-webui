import { assistantSchedules } from "../core/assistant-schedules.js";
import { setupSuggestions } from "../core/setup-suggestions.js";
/*
 * routes/org-assistant-edit.ts — the assistant page's Edit dialogs and its
 * direct stage switch (assistant-sessions WU 9B, AS-14).
 *
 *   POST /api/org/leads/:leadId/settings/:group   body { rev, change }
 *     `leadwright state update <id> --group <group> --if-match <rev> --stdin`
 *     with the operator secret on stdin (`runLeadwrightOperatorCli`). One
 *     group per dialog, the same groups Leadwright knows: skill, approver,
 *     wake-output, stage, roots, budget, status. A record that changed since
 *     the page read it is 412 `conflict` carrying the record as it is now
 *     (`current`, projected to `AssistantSettingsSnapshot`), so the dialog can
 *     show the new state instead of a bare "try again".
 *
 * The `change` the browser sends is the dialog's own shape, validated here
 * before the CLI runs, then turned into Leadwright's fields:
 *   skill        { skill }              only a skill this server's skill check
 *                                       reported (`core/skill-check-ledger.ts`):
 *                                       a skill change always goes through the
 *                                       check (AS-14), also for a direct call
 *   approver     { approver }           "you", or the id it reports to (AS-12)
 *   wake-output  { wake, outputName }   wake = { schedule } | { event: { type, from? } };
 *                                       the output keeps its `check` (read from
 *                                       the state file; a newer record is 412 anyway)
 *   stage        { stage }
 *   roots        { readRoots, writeRoots }  absolute folders
 *   budget       { usd }                usd >= 0 or null (no cap); the window and
 *                                       thresholds are kept; without a budget only
 *                                       the window is sent and Leadwright's own
 *                                       schema fills its thresholds' defaults
 *   status       { status }             active | inactive | archived
 *
 * Guards, mounted by `external-routes-wiring.ts` on the start router like WU
 * 6's approvals: the host allowlist, the ONE operator-route guard (a trusted
 * Origin and Sec-Fetch-Site, audited with the User-Agent, in the shared
 * audit file), `orgWriteGuard` (JSON POST, no cross-site) and a body cap
 * that stops reading at 32 KiB (413). A `rev` older than the record read
 * now is 412 at once, without a CLI spawn; Leadwright's If-Match still
 * decides the race that remains between this read and its write. Then
 * `requireChartLead`: the id is a non-archived assistant of a present state
 * file (400 malformed, 403 not on the chart, the reader's own failure for an
 * absent or broken file), so the CLI never sees an id that could read as an
 * option. Refusals reach the browser as status, code and a slug reason; a
 * validation refusal of the operator's own value keeps Leadwright's sentence
 * (it names the field). A 502 with `outcomeUnknown: true` may have written:
 * the page re-reads.
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json` v1
 * (origin/main 99da696, unit 9): `state update <id> --group <skill|approver|
 * wake-output|stage|roots|budget|status> --if-match <rev> --stdin` -> { id,
 * assistant, changed }; a stale revision is exit 4 `conflict` with
 * `error.current` = the record as it is now.
 */

import path from "node:path";


import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import { leadwrightCliHttp, runLeadwrightOperatorCli, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { learningFocus } from "../core/learning-focus.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import type { SkillCheckLedger } from "../core/skill-check-ledger.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import type { AssistantEditGroup, AssistantSettingsSavedView, AssistantSettingsSnapshot } from "../types/org-assistant-edit.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { CONTROL_RE, REASON_SLUG, SKILL_NAME_RE } from "./org-assistant-wizard.js";
import { orgWriteGuard } from "./org-write-guard.js";

export const EDIT_GROUPS: readonly AssistantEditGroup[] = ["focus", "schedules", "setup-suggestions", "skill", "approver", "reporting", "wake-output", "stage", "roots", "budget", "status"];
const STAGES = ["watches", "proposes", "acts"] as const;
const STATUSES = ["active", "inactive", "archived"] as const;
/** Leadwright's fixed wake events (the state schema's enum) besides `output_approved`. */
const FIXED_EVENTS = new Set(["triage_entry", "campaign_stopped", "watched_session_stopped", "task_done", "file_changed"]);
const MAX_BODY_CHARS = 32 * 1024;
const MAX_ROOTS = 50;
const MAX_TEXT = 1000;
/** The one field Leadwright's budget requires (`schemas/leadwright-state.schema.json`); it defaults the thresholds itself. */
const NEW_BUDGET = { window: "rolling-7d" };

export interface AssistantEditRouteDeps {
  leadsRoot: string;
  honoHost: string;
  leadwrightCheckoutRoot: string | undefined;
  /** The operator-route guard (`createOperatorRouteGuard`) with the shared audit sink. */
  operatorGuard: MiddlewareHandler;
  /** The skills this server's skill check reported; the skill group sets only those. */
  skillCheckLedger: SkillCheckLedger;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** Test seam: the operator CLI call. */
  runOperatorCli?: typeof runLeadwrightOperatorCli;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = MAX_TEXT): value is string => typeof value === "string" && value.trim() !== "" && value.length <= max && !CONTROL_RE.test(value);

/** An absolute folder with no `..` segment (Leadwright refuses relative roots). */
export function isAbsoluteFolder(p: unknown): p is string {
  if (!isText(p) || p.split(/[\\/]/).some((s) => s === "..")) return false;
  return path.win32.isAbsolute(p) || path.posix.isAbsolute(p);
}

type Built = { ok: true; change: Record<string, unknown> } | { ok: false; status: 400 | 409; error: string };

const bad = (error: string): Built => ({ ok: false, status: 400, error });

export function wakeOf(value: unknown): Record<string, unknown> | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1) return null;
  if (keys[0] === "schedule") return isText(value.schedule, 200) ? { schedule: value.schedule.trim() } : null;
  const event = value.event;
  if (keys[0] !== "event" || !isObject(event) || typeof event.type !== "string") return null;
  if (event.type === "output_approved") {
    return typeof event.from === "string" && LEAD_ID_RE.test(event.from) && Object.keys(event).length === 2 ? { event: { type: event.type, from: event.from } } : null;
  }
  return FIXED_EVENTS.has(event.type) && Object.keys(event).length === 1 ? { event: { type: event.type } } : null;
}

/** The dialog's change, validated, as Leadwright's fields of that group. `record` is the assistant as read now. */
export function buildChange(group: AssistantEditGroup, change: Record<string, unknown>, record: Record<string, unknown>, ledger?: SkillCheckLedger): Built {
  switch (group) {
    case "schedules": {
      const schedules=assistantSchedules(change.schedules);
      return Object.keys(change).length===1&&schedules?{ok:true,change:{schedules}}:bad("invalid_schedules");
    }
    case "setup-suggestions": {
      const suggestions=setupSuggestions(change.setupSuggestions);
      return Object.keys(change).length===1&&suggestions?{ok:true,change:{setupSuggestions:suggestions}}:bad("invalid_setup_suggestions");
    }
    case "focus": {
      const { watcherFocus, learningFocus: rawFocus } = change;
      if (!Object.keys(change).length || Object.keys(change).some(key=>key!=="watcherFocus"&&key!=="learningFocus") ||
          (watcherFocus !== undefined && !focusLine(watcherFocus))) return bad("invalid_focus");
      const structured = rawFocus === null ? null : learningFocus(rawFocus);
      if (rawFocus !== undefined && structured === undefined) return bad("invalid_focus");
      return { ok: true, change: { ...(watcherFocus!==undefined?{watcherFocus}:{}), ...(rawFocus!==undefined?{learningFocus:structured}:{}) } };
    }
    case "skill": {
      const skill = change.skill;
      if (typeof skill !== "string" || !SKILL_NAME_RE.test(skill)) return bad("invalid_skill");
      if (!ledger?.has(skill)) return { ok: false, status: 409, error: "skill_not_checked" };
      return { ok: true, change: { skill } };
    }
    case "reporting": {
      const parent = change.reportsTo;
      if (Object.keys(change).length !== 1 || (parent !== null && (typeof parent !== "string" || !LEAD_ID_RE.test(parent)))) return bad("invalid_reporting_line");
      return { ok: true, change: { reports_to: parent } };
    }
    case "approver": {
      const approver = change.approver;
      // AS-12: the operator, or the assistant it reports to; never itself (Leadwright checks that too).
      if (approver === "you" || (typeof approver === "string" && approver === record.reports_to)) return { ok: true, change: { approver } };
      return bad("invalid_approver");
    }
    case "wake-output": {
      const wake = wakeOf(change.wake);
      if (wake === null) return bad("invalid_wake");
      if (!isText(change.outputName, 200)) return bad("invalid_output");
      const output = isObject(record.output) ? record.output : {};
      return { ok: true, change: { wake, output: { ...output, name: change.outputName.trim() } } };
    }
    case "stage":
      return (STAGES as readonly unknown[]).includes(change.stage) ? { ok: true, change: { stage: change.stage } } : bad("invalid_stage");
    case "roots": {
      const lists = [change.readRoots, change.writeRoots, change.protectedReadRoots ?? []];
      if (!lists.every((l) => Array.isArray(l) && l.length <= MAX_ROOTS && l.every(isAbsoluteFolder))) return bad("invalid_roots");
      return { ok: true, change: { readRoots: change.readRoots, writeRoots: change.writeRoots,
        ...(change.protectedReadRoots === undefined ? {} : { protectedReadRoots: change.protectedReadRoots }) } };
    }
    case "budget": {
      const usd = change.usd;
      if (usd !== null && (typeof usd !== "number" || !Number.isFinite(usd) || usd < 0 || usd > 1e9)) return bad("invalid_budget");
      const budget = isObject(record.budget) ? record.budget : NEW_BUDGET;
      const model = change.launchModel;
      const learning = change.learningModel;
      const exact = (value: unknown): value is string => typeof value === "string" && value.length <= 100 && /^claude-(?:sonnet|opus|haiku)-[0-9]{1,2}-[0-9]{1,2}$/.test(value);
      if (model !== undefined && model !== null && !exact(model)) return bad("invalid_budget");
      if (learning !== undefined && learning !== "inherit" && learning !== "assistant" && !exact(learning)) return bad("invalid_budget");
      const next = { ...budget, usd, ...(model === undefined || model === null ? {} : { launch_model: model }),
        ...(learning === undefined ? {} : { learning_model: learning }) };
      if (model === null) delete (next as Record<string, unknown>).launch_model;
      return { ok: true, change: { budget: next } };
    }
    case "status":
      return (STATUSES as readonly unknown[]).includes(change.status) ? { ok: true, change: { status: change.status } } : bad("invalid_status");
  }
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** A Leadwright assistant record as the dialog shows it; null when it is not one. */
export function settingsSnapshot(record: unknown): AssistantSettingsSnapshot | null {
  if (!isObject(record) || typeof record.rev !== "number" || typeof record.skill !== "string") return null;
  const stage = record.stage ?? "watches";
  if (!(STAGES as readonly unknown[]).includes(stage) || !(STATUSES as readonly unknown[]).includes(record.status)) return null;
  const output = isObject(record.output) && typeof record.output.name === "string" ? record.output.name : null;
  const wake = isObject(record.wake) ? record.wake : {};
  const event = isObject(wake.event) ? wake.event : null;
  const budget = isObject(record.budget) ? record.budget : {};
  const usd = budget.usd;
  if (output === null) return null;
  return {
    rev: record.rev,
    skill: record.skill,
    stage: stage as AssistantSettingsSnapshot["stage"],
    status: record.status as AssistantSettingsSnapshot["status"],
    ...(assistantSchedules(record.schedules)?{schedules:assistantSchedules(record.schedules)}:{}),
    wakeSchedule: typeof wake.schedule === "string" ? wake.schedule : null,
    wakeEvent: typeof event?.type === "string" ? event.type : null,
    wakeFrom: typeof event?.from === "string" ? event.from : null,
    output,
    approver: typeof record.approver === "string" ? record.approver : "you",
    readRoots: strings(record.readRoots),
    ...(Array.isArray(record.protectedReadRoots) ? { protectedReadRoots: strings(record.protectedReadRoots) } : {}),
    writeRoots: strings(record.writeRoots),
    budgetUsd: typeof usd === "number" && Number.isFinite(usd) ? usd : null,
    ...(typeof budget.launch_model === "string" ? { budgetModel: budget.launch_model } : {}),
    ...(typeof budget.learning_model === "string" ? { learningModel: budget.learning_model } : {}),
  };
}

function pickSaved(id: string): (reply: LeadwrightCliReply) => AssistantSettingsSavedView | null {
  return (reply) => {
    const assistant = reply.assistant;
    if (reply.id !== id || !isObject(assistant) || typeof assistant.rev !== "number" || typeof reply.changed !== "boolean") return null;
    return { id, rev: assistant.rev, changed: reply.changed };
  };
}

async function readBody(c: Context): Promise<Record<string, unknown> | null> {
  const text = await c.req.text();
  if (text.length > MAX_BODY_CHARS) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

function focusLine(value: unknown): value is string {
  return typeof value === "string" && value.length <= 500 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
}

export function registerAssistantEditRoutes(app: Hono, deps: AssistantEditRouteDeps): void {
  const capBody = bodyLimit({ maxSize: MAX_BODY_CHARS, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  const guards = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, capBody);

  let refining = false;
  app.post("/api/org/leads/:leadId/refine-focus", guards, async c => {
    const gate = requireChartLead(c, c.req.param("leadId"), { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    const body = await readBody(c);
    if (!body || Object.keys(body).some(key=>!["text","turns","structured","assistantRevision"].includes(key)) ||
        (body.structured !== undefined && body.structured !== true) ||
        (body.structured===true && (!Number.isSafeInteger(body.assistantRevision)||Number(body.assistantRevision)<1||!(typeof body.text==="string" && body.text.length<=6400 && !/[\p{Cf}\p{Zl}\p{Zp}\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/u.test(body.text)))) ||
        (body.structured!==true && (body.assistantRevision!==undefined || !focusLine(body.text))) || !Array.isArray(body.turns) ||
        body.turns.length > 3 || !body.turns.every(t => isObject(t) && Object.keys(t).length === 2 &&
          focusLine(t.question) && t.question.trim() && focusLine(t.answer) && t.answer.trim())) {
      return c.json({ error: "invalid_focus" }, 400);
    }
    if (refining) return c.json({ error: "focus_busy" }, 429);
    refining = true;
    try {
      const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
      const result = await run(deps.leadwrightCheckoutRoot, ["skill", "refine-focus"], {
        leadsRoot: deps.leadsRoot, requiredCommandUsage: "skill refine-focus --stdin",
        timeoutMs: 130_000, input: { focus: { text: body.text, turns: body.turns, ...(body.structured===true?{structured:true,assistantId:c.req.param("leadId"),assistantRevision:body.assistantRevision}:{}) } },
        ...(body.structured===true?{requiredLearningFocusVersion:1}:{}),
      });
      if (result.kind !== "ok") return c.json({ error: "refinement_unavailable" }, 503);
      const { question, draft, costUsd } = result.reply;
      const structured = learningFocus(result.reply.learningFocus);
      if (result.reply.learningFocus!==undefined && (!structured || body.structured!==true)) return c.json({error:"invalid_suggestion"},502);
      if (!focusLine(question) || !focusLine(draft) ||
          (body.structured===true ? (draft!=="" || !!question.trim()===!!structured) : !!question.trim()===!!draft.trim()) ||
          typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd < 0 || costUsd > 0.5) {
        return c.json({ error: "invalid_suggestion" }, 502);
      }
      return c.json({ question, draft, costUsd, ...(structured?{learningFocus:structured}:{}) }, 200, { "Cache-Control": "no-store" });
    } finally {
      refining = false;
    }
  });

  app.post("/api/org/leads/:leadId/settings/:group", guards, async (c) => {
    const id = c.req.param("leadId");
    const group = c.req.param("group") as AssistantEditGroup;
    if (!EDIT_GROUPS.includes(group)) return c.json({ error: "invalid_group" }, 400);
    const body = await readBody(c);
    if (body === null) return c.json({ error: "invalid_body" }, 400);
    const rev = body.rev;
    if (typeof rev !== "number" || !Number.isSafeInteger(rev) || rev < 1) return c.json({ error: "invalid_rev" }, 400);
    if (!isObject(body.change)) return c.json({ error: "invalid_change" }, 400);

    if (!LEAD_ID_RE.test(id)) return c.json({ error: "invalid_lead_id" }, 400);
    // The dialog started from an older record: the same 412 Leadwright would give, without spawning it.
    // Checked before the chart gate, so a record another writer archived meanwhile is a 412 with its
    // new state too, not a bare 403 (AS-14); a current rev of an archived record is still refused below.
    const before = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    const seen = before.ok ? (before.state.assistants ?? {})[id] : undefined;
    if (isObject(seen) && typeof seen.rev === "number" && seen.rev !== rev) return c.json({ error: "conflict", current: settingsSnapshot(seen) }, 412);

    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    const record = read.ok ? (read.state.assistants ?? {})[id] : undefined;
    if (record === undefined) return c.json({ error: "unknown_lead" }, 403); // gone between the gate and this read
    const built = buildChange(group, body.change, record, deps.skillCheckLedger);
    if (!built.ok) return c.json({ error: built.error }, built.status);

    const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
    const args = ["state", "update", id, "--group", group, "--if-match", String(rev)];
    const schedules = group === "schedules" ? assistantSchedules(built.change.schedules) : undefined;
    const requiresWeekday = schedules && [...schedules.observation, ...schedules.work].some(row => row.weekday !== undefined);
    const outcome = await run(deps.leadwrightCheckoutRoot, args, {
      leadsRoot: deps.leadsRoot, input: { change: built.change },
      ...(group === "focus" && Object.hasOwn(built.change,"learningFocus") ? {requiredLearningFocusVersion:1} : {}),
      ...(group === "schedules" ? {requiredAssistantSchedulesVersion:1} : {}),
      ...(requiresWeekday ? {requiredAssistantScheduleWeekdayVersion:1} : {}),
      ...(group === "setup-suggestions" ? {requiredCreatorSuggestionsVersion:1} : {}),
      ...(group === "reporting" || group === "focus" ? {requiredCommandUsage: `state update <id> --group ${group} --if-match <rev> --stdin`} : {}),
    });
    if (group === "schedules" && outcome.kind === "transport_failed" && outcome.code === "command_unsupported") return c.json({error:"schedules_update_required"},503);
    if (group === "setup-suggestions" && outcome.kind === "transport_failed" && outcome.code === "command_unsupported") return c.json({error:"suggestions_update_required"},503);
    if (group === "focus" && outcome.kind === "transport_failed" && outcome.code === "command_unsupported") {
      return c.json({ error: "focus_update_required" }, 503);
    }
    if (outcome.kind !== "ok") {
      const http = leadwrightCliHttp(outcome);
      if (outcome.kind === "refused") console.warn(`[assistant-edit] leadwright state update --group ${group} refused (${outcome.exit}): ${String(outcome.reply.error?.message ?? "").slice(0, 300)}`);
      if (outcome.kind === "refused" && outcome.exit === "conflict") {
        // AS-14: the dialog shows the new state, projected to the fields an Edit shows (never Leadwright's whole record).
        return c.json({ error: "conflict", current: settingsSnapshot(outcome.reply.error?.current) }, 412);
      }
      const rawReason = outcome.kind === "refused" ? outcome.reply.error?.reason : http.body.reason;
      const reason = typeof rawReason === "string" && REASON_SLUG.test(rawReason) ? rawReason : undefined;
      const keep = outcome.kind === "refused" && outcome.exit === "validation";
      const unknown = http.body.outcomeUnknown === true || http.body.applied === true ? { outcomeUnknown: true } : {};
      return c.json({ error: http.body.error, ...(reason !== undefined ? { reason } : {}), ...(keep ? { message: http.body.message } : {}), ...unknown }, http.status);
    }
    const saved = pickSaved(id)(outcome.reply);
    if (saved === null) {
      console.warn("[assistant-edit] leadwright state update gave an unexpected reply");
      // Exit 0: the write most likely happened; the page must re-read rather than trust its old view.
      return c.json({ error: "leadwright_reply_invalid", outcomeUnknown: true }, 502);
    }
    return c.json(saved, 200);
  });
}
