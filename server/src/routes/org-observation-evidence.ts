import type { Hono, MiddlewareHandler } from "hono";

import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { type OrgFileReadDeps, orgFileReadCore } from "../external/org/file-read.js";
import { decisionOwnerFailure } from "../external/org/decision-owner.js";
import { pluginReviewKind } from "../external/org/plugin-review.js";
import { blockDigest } from "../external/org/proposed-line.js";
import { parseDecisionIdentity } from "../external/org/decision-request-common.js";
import { parseProposedEntries } from "../external/org/proposed-entry-format.js";
import { daemonTail, EVIDENCE_BULLET_RE, parseEvidence } from "../external/org/proposed-grammar.js";
import type { SourceRef } from "../external/org/proposed-evidence-pointer.js";

type ExcerptRef = Extract<SourceRef, { kind: "known" }>;

interface ObservationEvidenceDeps extends OrgFileReadDeps {
  leadwrightCheckoutRoot?: string;
  operatorRouteGuard?: MiddlewareHandler;
}

const COMMAND_USAGE = "observation evidence <assistant-id> <pointer> --stdin";
const CODEX_KEY = /^_codex-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const UNAVAILABLE = { available: false };

function proposalEvidence(deps: OrgFileReadDeps, timestamp: string, leadId: string) {
  if (decisionOwnerFailure(deps.leadsRoot, leadId) !== null) return null;
  const file = orgFileReadCore(deps, "decisions-proposed.md");
  if (file.kind !== "file") return null;
  const matches = parseProposedEntries(file.body.toString("utf8")).filter(
    (entry) => entry.timestamp === timestamp && entry.leadId === leadId,
  );
  if (matches.length !== 1) return null;

  const entry = matches[0];
  // Only structural bullets outside the proposal's fence can supply evidence.
  const evidence = daemonTail(entry.block.split("\n"))
    .map((line) => EVIDENCE_BULLET_RE.exec(line)?.[1])
    .filter((value): value is string => value !== undefined);
  if (evidence.length !== 1) return null;

  const { source } = parseEvidence(evidence[0]);
  if (source.kind !== "known" || Number(source.message) < 1 || !Number.isFinite(Date.parse(source.time))) return null;
  if (source.session.startsWith("_codex-") && !CODEX_KEY.test(source.session)) return null;
  return { entry, source };
}

function projectObservation(value: unknown, ref: ExcerptRef, block: string) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  // Only a validated plugin review may cite an agent result. Never trust a caller-supplied kind.
  const provenance = Object.hasOwn(value, "provenance") ? (value as Record<string, unknown>).provenance : undefined;
  if (provenance !== undefined && (provenance !== "work-outcome" || pluginReviewKind(block) !== "review")) return null;
  const { session, time, n, text, source, context, project, truncated, contextTruncated } = value as Record<string, unknown>;
  const expectedSource = CODEX_KEY.test(ref.session) ? "codex" : "claude";
  if (session !== ref.session || time !== ref.time || n !== Number(ref.message) || typeof text !== "string") return null;
  if (source !== expectedSource && !(expectedSource === "claude" && source === undefined)) return null;
  if (context !== undefined && typeof context !== "string") return null;
  if (project !== undefined && (typeof project !== "string" || /[\\/:]/.test(project))) return null;
  if (truncated !== undefined && typeof truncated !== "boolean") return null;
  if (contextTruncated !== undefined && typeof contextTruncated !== "boolean") return null;
  return { session, time, n, text, provenance, source, context, project, truncated, contextTruncated };
}

export function registerObservationEvidenceRoute(app: Hono, deps: ObservationEvidenceDeps): void {
  const guard: MiddlewareHandler = deps.operatorRouteGuard ?? (async (c) => c.json({ error: "operator_route_unavailable" }, 503));
  app.post("/api/org/decisions/observation-evidence", guard, async (c) => {
    c.header("Cache-Control", "no-store");
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }

    const request = (body ?? {}) as { timestamp?: unknown; leadId?: unknown; digest?: unknown };
    const id = parseDecisionIdentity(request);
    if (!id.ok) return c.json({ error: id.body.error }, id.status);
    const match = proposalEvidence(deps, id.timestamp, id.leadId);
    if (match === null || request.digest !== blockDigest(match.entry.block)) return c.json(UNAVAILABLE, 200);
    const { entry, source } = match;
    const pointer = [source.session, source.time, source.message].join(":");

    // Ask Leadwright again on each request so grant withdrawal takes effect before cleanup.
    const result = await runLeadwrightOperatorCli(deps.leadwrightCheckoutRoot, ["observation", "evidence", entry.leadId, pointer], {
      leadsRoot: deps.leadsRoot,
      requiredCommandUsage: COMMAND_USAGE,
    });
    if (result.kind !== "ok") return c.json(UNAVAILABLE, 200);
    const observation = projectObservation(result.reply.observation, source, entry.block);
    if (observation === null || proposalEvidence(deps, id.timestamp, id.leadId)?.entry.block !== entry.block) {
      return c.json(UNAVAILABLE, 200);
    }
    return c.json({ available: true, observation }, 200);
  });
}
