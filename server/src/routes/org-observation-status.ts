import { realpath } from "node:fs/promises";
import path from "node:path";

import type { Hono } from "hono";
import { readRegularJsonlTail, readSmallRegularFile } from "../core/session-info/small-file.js";
import { requireChartLead } from "./org-chart-lead-guard.js";

const PROBLEMS = ["not_configured", "access_revoked", "unsupported_format", "source_changed", "read_failed", "capacity_reached"] as const;
const UNKNOWN = { claude: null, codex: null };
const MAX_STATUS_BYTES = 8192;
const MAX_AUDIT_TAIL_BYTES = 256 * 1024;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function timestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

function count(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function source(value: unknown) {
  const status = object(value);
  if (status === null) return null;
  const { lastAttemptAt, lastSuccessAt, pending, excluded, problem, lastReviewAt } = status;
  if ((lastAttemptAt !== null && !timestamp(lastAttemptAt)) || (lastSuccessAt !== null && !timestamp(lastSuccessAt))) return null;
  if (!count(pending) || !count(excluded)) return null;
  const knownProblem = PROBLEMS.find((code) => code === problem);
  if (problem !== null && knownProblem === undefined) return null;
  const countsAvailable = problem === null || problem === "capacity_reached";
  return {
    lastAttemptAt,
    lastSuccessAt,
    ...(lastReviewAt === null || timestamp(lastReviewAt) ? { lastReviewAt } : {}),
    pending: countsAvailable ? pending : null,
    excluded: countsAvailable ? excluded : null,
    problem: knownProblem ?? null,
  };
}

function historicalSource(value: unknown) {
  const summary = object(value);
  if (summary === null) return null;
  const { queued, working, ready, incomplete, unavailable } = summary;
  if (!count(queued) || !count(working) || !count(ready) || !count(incomplete) || !count(unavailable) ||
      queued === null || working === null || ready === null || incomplete === null || unavailable === null ||
      queued + working + ready + incomplete + unavailable > 32) return null;
  return { queued, working, ready, incomplete, unavailable };
}

type WakeStatus = { at: string; state: "started" | "unconfirmed" | "refused"; problem?: "folder_untrusted" | "start_failed" };

async function lastWake(leadsRoot: string, leadId: string): Promise<WakeStatus | undefined> {
  try {
    const filename = path.join(await realpath(leadsRoot), leadId, "audit.jsonl");
    if (path.relative(filename, await realpath(filename)) !== "") return undefined;
    const lines = await readRegularJsonlTail(filename, MAX_AUDIT_TAIL_BYTES);
    if (lines === null || path.relative(filename, await realpath(filename)) !== "") return undefined;
    for (const raw of lines.reverse()) {
      let row: Record<string, unknown> | null;
      try { row = object(JSON.parse(raw)); } catch { continue; }
      if (row?.lead_id !== leadId || !timestamp(row.ts)) continue;
      const data = object(row.data);
      if (row.kind === "wake_session_started") {
        return { at: row.ts, state: data?.unconfirmed === false ? "started" : "unconfirmed" };
      }
      if (row.kind === "wake_start_refused") {
        const untrusted = data?.stage === "start" && typeof data.reason === "string" && /^folder_untrusted(?::|$)/.test(data.reason);
        return { at: row.ts, state: "refused", problem: untrusted ? "folder_untrusted" : "start_failed" };
      }
    }
  } catch {
    // Missing or unreadable audit data leaves the most recent wake unknown.
  }
  return undefined;
}

async function readObservationStatus(leadsRoot: string, leadId: string) {
  try {
    const root = await realpath(leadsRoot);
    const filename = path.join(root, leadId, "observations", "status.json");
    // Require the exact canonical location, including the assistant and observations components.
    if (path.relative(filename, await realpath(filename)) !== "") return UNKNOWN;
    const text = await readSmallRegularFile(filename, MAX_STATUS_BYTES);
    if (text === null || path.relative(filename, await realpath(filename)) !== "") return UNKNOWN;
    const doc = object(JSON.parse(text));
    const sources = object(doc?.sources);
    if (doc?.version !== 1 || sources === null) return UNKNOWN;
    const historical = object(doc.historical);
    return { claude: source(sources.claude), codex: source(sources.codex), ...(historical === null ? {} : {
      historical: { claude: historicalSource(historical.claude), codex: historicalSource(historical.codex) },
    }) };
  } catch {
    return UNKNOWN;
  }
}

export function registerObservationStatusRoute(app: Hono, deps: { leadsRoot: string }): void {
  app.get("/api/org/leads/:leadId/observation-status", async (c) => {
    const leadId = c.req.param("leadId");
    const gate = requireChartLead(c, leadId, deps);
    if (!gate.ok) return gate.response;
    c.header("Cache-Control", "no-store");
    const [status, wake] = await Promise.all([readObservationStatus(deps.leadsRoot, leadId), lastWake(deps.leadsRoot, leadId)]);
    return c.json({ ...status, ...(wake === undefined ? {} : { wake }) }, 200);
  });
}
