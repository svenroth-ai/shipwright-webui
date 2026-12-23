import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { createCliReadLimiter } from "./org-cli-read-gate.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { consolidationReply, consolidationRequest } from "./org-skill-consolidation.js";
import { orgWriteGuard } from "./org-write-guard.js";

const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown, max = 4000): value is string => typeof value === "string" && value.length <= max;
const token = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const line = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const hash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{16}$/.test(value);

function requestOf(raw: unknown) {
  const v = object(raw);
  if (!v) return null;
  const { action } = v;
  const count = Object.keys(v).length;
  if (action === "status" && count === 1) return { action };
  if (action === "prepare" && count === 3 && line(v.line) && hash(v.hash)) return { action, line: v.line, hash: v.hash };
  if ((action === "activate" || action === "rollback") && count === 2 && token(v.token)) return { action, token: v.token };
  return null;
}
type Request = NonNullable<ReturnType<typeof requestOf>>;

function versionOf(raw: unknown) {
  const v = object(raw);
  if (!v || (v.audit !== undefined && !text(v.audit, 6000)) || !token(v.token) || !text(v.title, 300) || !text(v.summary) || !line(v.line) || !hash(v.hash) ||
      !Array.isArray(v.changes) || v.changes.length > 16 || !Array.isArray(v.checks) || v.checks.length > 32 ||
      !v.checks.every((check) => text(check)) || !Array.isArray(v.examples) || v.examples.length > 16) return null;
  const changes = [];
  const paths = new Set<string>();
  for (const rawChange of v.changes) {
    const change = object(rawChange);
    if (!change || typeof change.path !== "string" || paths.has(change.path) ||
        !(change.path === "SKILL.md" || /^scripts\/lw-[a-f0-9]{64}\.json$/.test(change.path)) ||
        !(change.before === null || text(change.before, 131_072)) || !(change.after === null || text(change.after, 131_072))) return null;
    paths.add(change.path);
    changes.push({ path: change.path, before: change.before, after: change.after });
  }
  const examples = [];
  for (const row of v.examples) {
    const example = object(row);
    if (!example || !text(example.input) || !text(example.expected)) return null;
    examples.push({ input: example.input, expected: example.expected });
  }
  return { audit: v.audit, token: v.token, title: v.title, summary: v.summary, changes, checks: v.checks, examples, line: v.line, hash: v.hash };
}

function evolutionOf(raw: unknown, request: Request, id: string) {
  const v = object(raw);
  if (!v || !text(v.skill, 300) || !v.skill || !Array.isArray(v.affected) || v.affected.length > 512 ||
      !v.affected.includes(id) || new Set(v.affected).size !== v.affected.length ||
      !v.affected.every((owner) => text(owner, 128) && LEAD_ID_RE.test(owner)) ||
      (v.message !== undefined && !text(v.message))) return null;
  const draft = v.draft === undefined ? undefined : versionOf(v.draft);
  const current = v.current === undefined ? undefined : versionOf(v.current);
  if (request.action === "status" && draft && !draft.audit?.trim() && current)
    return { skill: v.skill, affected: v.affected, current, message: "Prepare a new suggestion to review the older draft." };
  if ((draft && !draft.audit?.trim()) || draft === null || current === null ||
      (request.action === "prepare" && draft && (draft.line !== request.line || draft.hash !== request.hash)) ||
      (request.action === "activate" && (draft || current?.token !== request.token)) ||
      (request.action === "rollback" && (draft || current))) return null;
  return { skill: v.skill, affected: v.affected, ...(draft && { draft }), ...(current && { current }),
    ...(v.message !== undefined && { message: v.message }) };
}

export function registerSkillEvolutionRoute(app: Hono, deps: SkillWriteRouteDeps) {
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "body_too_large" }, 413) }));
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const prepares = createCliReadLimiter(1);
  app.post("/api/org/leads/:leadId/skill/evolve", guard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const raw = await c.req.json().catch(() => null);
    const request = requestOf(raw) ?? consolidationRequest(raw);
    if (!request) return c.json({ error: "invalid_evolution" }, 400);
    const args = ["skill", "evolve", id];
    const reading = request.action === "status" || request.action === "consolidation-status";
    const preparing = request.action === "prepare" || request.action === "consolidation-prepare";
    const execute = () => run(deps.leadwrightCheckoutRoot, args, {
      leadsRoot: deps.leadsRoot, requiredCommandUsage: request.action === "consolidation-version-rollback" || ("delivery" in request && request.delivery === "version")
        ? "skill evolve <id> --stdin (consolidation versions)" : "scope" in request ? "skill evolve <id> --stdin (consolidation)" : request.action === "activate" || request.action === "prepare" ? "skill evolve <id> --stdin (audit required)" : "skill evolve <id> --stdin",
      timeoutMs: reading ? 30_000 : 255_000, input: { evolution: request },
    });
    const slot = preparing
      ? await prepares.run(JSON.stringify([id, request]), execute) : { ok: true as const, value: await execute() };
    if (!slot.ok) return c.json({ error: "evolution_busy" }, 429);
    if (slot.value.kind === "transport_failed" && slot.value.code === "command_unsupported") return c.json({ error: "skill_evolution_unavailable" }, 503);
    const result = answerCliOutcome(c, slot.value, args,
      (reply) => {
        if (reply.id !== undefined && reply.id !== id) return null;
        if (!("scope" in request)) return evolutionOf(reply.evolution, request, id);
        const value = object(reply.evolution);
        if (!value || !text(value.skill, 300) || !Array.isArray(value.affected) || value.affected.length > 128 ||
            !value.affected.includes(id) || !value.affected.every((owner) => text(owner, 128) && LEAD_ID_RE.test(owner)) ||
            new Set(value.affected).size !== value.affected.length ||
            (request.scope === "personal" && value.affected.length !== 1)) return null;
        const consolidation = consolidationReply(value.consolidation, request);
        return consolidation ? { skill: value.skill, affected: value.affected, consolidation } : null;
      },
      { checkId: false, write: !reading, tag: "org-skill-evolution" });
    return result.ok ? c.json(result.value, 200, { "Cache-Control": "no-store" }) : result.response;
  });
}
