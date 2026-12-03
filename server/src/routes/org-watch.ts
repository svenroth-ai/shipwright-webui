/*
 * routes/org-watch.ts — the "Watched by" control of a task (assistant-sessions WU 12, AS-6; brief 4a: the task ->
 * watcher mapping is `watchedBy` in leadwright.json, set only through `leadwright watch set|clear` with the operator
 * secret).
 *
 *   GET  /api/org/tasks/:taskId/watch   who watches the task and who may (B1's validated reader; no CLI). 404
 *     `leadwright_absent` without the state file (the control is then not shown at all); a damaged state file or a
 *     damaged `watchedBy` subtree is an error, never "nobody watches".
 *   POST /api/org/tasks/:taskId/watch   body { assistant: "<id>" } sets, { assistant: null } clears: `leadwright watch
 *     set <taskId> --assistant <id>` / `watch clear <taskId>`, operator only. Same guards as the approval POSTs (host
 *     allowlist, the operator-route guard with its audit, `orgWriteGuard`, an 8 KB body limit). The operator secret goes
 *     to the CLI on stdin only. Nothing is written into a session: a watcher answers later, through the WU 11 route.
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json` v1 (vendored, origin/main d97a9577): `watch set
 * <taskId> --assistant <id>` -> { taskId, watch: { assistant, setBy, at }, changed }, `watch clear <taskId>` ->
 * { taskId, cleared: { assistant, ... } }; refusals: not-found (no such task or assistant; clear of an unwatched task),
 * validation (an archived assistant; the task's own claimant). A reply that does not read as asked is 502
 * `leadwright_reply_invalid` with `outcomeUnknown: true`.
 */

import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import type { LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import type { WatchCandidateView, WatchChangeView, WatchView } from "../types/org-watch.js";
import { readBody } from "./org-approval-input.js";
import { operatorCall, requireLeadwright, RECORD_KEY_RE, type ApprovalRouterDeps } from "./org-approvals.js";
import { cliReadSiteGuard } from "./org-cli-read-gate.js";
import { orgWriteGuard } from "./org-write-guard.js";
import { refuseWithoutFetchMetadata } from "../lib/operator-route-guard.js";
import { createExclusive } from "./org-exclusive.js";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const STAGES = new Set(["watches", "proposes", "acts"]);
const stageOf = (value: unknown): WatchCandidateView["stage"] => (typeof value === "string" && STAGES.has(value) ? (value as WatchCandidateView["stage"]) : "watches");

/** `GET /api/org/tasks/:taskId/watch`; registered inside `createOrgApiRouter` (host allowlist + orgWriteGuard run first). */
export function registerWatchReadRoute(app: Hono, deps: { leadsRoot: string; openSync?: LeadwrightStateReadDeps["openSync"] }): void {
  app.get("/api/org/tasks/:taskId/watch", cliReadSiteGuard, (c) => {
    const taskId = c.req.param("taskId");
    if (!RECORD_KEY_RE.test(taskId)) return c.json({ error: "invalid_task_id" }, 400);
    const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!read.ok) {
      const failure = stateFailureResponse(read);
      return c.json(failure.body, failure.status);
    }
    if (read.state.watchedByInvalid !== undefined) return c.json({ error: "leadwright_state_invalid", detail: read.state.watchedByInvalid }, 502);
    const assistants = read.state.assistants ?? {};
    const watch = read.state.watchedBy !== undefined && Object.hasOwn(read.state.watchedBy, taskId) ? read.state.watchedBy[taskId] : undefined;
    const known = watch !== undefined && Object.hasOwn(assistants, watch.assistant) ? assistants[watch.assistant] : undefined;
    const candidates: WatchCandidateView[] = Object.entries(assistants)
      .filter(([, a]) => a.status === "active" || a.status === "inactive")
      .map(([id, a]) => ({ id, name: a.name, stage: stageOf(a.stage), status: a.status as "active" | "inactive" }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const body: WatchView = {
      taskId,
      assistantId: watch?.assistant ?? null,
      assistantName: watch === undefined ? null : (known?.name ?? watch.assistant),
      stage: known === undefined || !STAGES.has(known.stage as string) ? null : stageOf(known.stage),
      at: watch?.at ?? null,
      candidates,
    };
    return c.json(body, 200);
  });
}

function pickSet(taskId: string, assistant: string): (reply: LeadwrightCliReply) => WatchChangeView | null {
  return (reply) => {
    if (reply.taskId !== taskId || !isObject(reply.watch) || reply.watch.assistant !== assistant || typeof reply.changed !== "boolean") return null;
    return { taskId, assistantId: assistant, changed: reply.changed };
  };
}

function pickClear(taskId: string): (reply: LeadwrightCliReply) => WatchChangeView | null {
  return (reply) => (reply.taskId === taskId && isObject(reply.cleared) ? { taskId, assistantId: null, changed: true } : null);
}

/** `POST /api/org/tasks/:taskId/watch`: mounted before the `/api/org/*` middleware (like the approval POSTs), with its own guards. */
export function registerWatchWriteRoute(app: Hono, deps: ApprovalRouterDeps): void {
  const capBody = bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  const guards = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, capBody);
  // One change per task at a time, as for the item decisions (`org-exclusive.ts`).
  const exclusive = createExclusive();
  app.post("/api/org/tasks/:taskId/watch", guards, async (c) => {
    const taskId = c.req.param("taskId");
    if (!RECORD_KEY_RE.test(taskId)) return c.json({ error: "invalid_task_id" }, 400);
    const body = await readBody(c);
    if (!body.ok) return body.response;
    const { assistant } = body.value;
    if (assistant !== null && (typeof assistant !== "string" || !LEAD_ID_RE.test(assistant))) return c.json({ error: "invalid_watch_request" }, 400);
    // Putting a watcher on a session lets it answer there: like `trust set` it needs the browser's own Sec-Fetch-Site (`clear` is the safe way back).
    if (assistant !== null) {
      const refused = refuseWithoutFetchMetadata(c);
      if (refused !== undefined) return refused;
    }
    const absent = requireLeadwright(c, deps);
    if (absent !== null) return absent;
    const args = assistant === null ? ["watch", "clear", taskId] : ["watch", "set", taskId, "--assistant", assistant];
    return exclusive(c, `watch:${taskId}`, (life) => operatorCall(c, deps, args, assistant === null ? pickClear(taskId) : pickSet(taskId, assistant), life));
  });
}
