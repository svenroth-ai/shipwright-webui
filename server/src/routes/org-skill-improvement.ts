import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import { createCliReadLimiter } from "./org-cli-read-gate.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { orgWriteGuard } from "./org-write-guard.js";

const object = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim() !== "" && v.length <= max;
const token = (v: unknown): v is string => typeof v === "string" && /^imp-[0-9a-f]{32}$/.test(v);
const line = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 9_999_999;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{16}$/.test(v);
const scope = (v: unknown): v is "personal" | "shared" => v === "personal" || v === "shared";
const source = (v: unknown): v is "skill" | "learning" => v === "skill" || v === "learning";

const coordinates = (number: unknown, digest: unknown) => line(number) && hash(digest);

function requestOf(raw: unknown) {
  const v = object(raw);
  if (!v || Object.keys(v).some((key) => !["action", "source", "scope", "line", "hash", "token"].includes(key))) return null;
  const { action, source: origin, scope: reach, line: number, hash: digest, token: proof } = v;
  if (action === "status") return Object.keys(v).length === 1 ? { action } : null;
  if (action === "undo") return scope(reach) && token(proof) && Object.keys(v).length === 3 ? { action, scope: reach, token: proof } : null;
  if (reach !== undefined && !scope(reach) || origin !== undefined && !source(origin)) return null;
  if (action === "assess" && origin === "learning" && scope(reach) && coordinates(number, digest) && proof === undefined) {
    return { action, source: origin, scope: reach, line: number, hash: digest };
  }
  if (action === "preview" && proof === undefined &&
      (origin !== "learning" && digest === undefined && (number === undefined || line(number)) || coordinates(number, digest))) {
    return { action, source: origin ?? "skill", scope: reach ?? "personal",
      ...(number === undefined ? {} : { line: number }), ...(digest === undefined ? {} : { hash: digest }) };
  }
  if (action === "apply" && scope(reach) && token(proof) && coordinates(number, digest)) {
    return { action, source: origin ?? "skill", scope: reach, line: number, hash: digest, token: proof };
  }
  return null;
}

type Request = NonNullable<ReturnType<typeof requestOf>>;

function owners(v: unknown, id?: string, personal = false): v is string[] {
  return Array.isArray(v) && v.length <= 512 && (!personal || v.length === 1) &&
    v.every((owner) => typeof owner === "string" && owner.length <= 128 && LEAD_ID_RE.test(owner)) &&
    (id === undefined || v.includes(id)) && new Set(v).size === v.length;
}

function programView(raw: unknown) {
  const p = object(raw);
  if (!p || !text(p.code, 4096) || !Array.isArray(p.tests) || p.tests.length < 2 || p.tests.length > 6) return null;
  const tests = [];
  for (const value of p.tests) {
    const t = object(value);
    if (!t || typeof t.input !== "string" || t.input.length > 1024 || typeof t.expected !== "boolean") return null;
    tests.push({ input: t.input, expected: t.expected });
  }
  return { code: p.code, tests };
}

function assessmentView(raw: unknown) {
  const a = object(raw);
  if (!a || !(a.state === "ready" || a.state === "unavailable" || a.state === "budget" || a.state === "pending") ||
      !text(a.message, 4000) || typeof a.cached !== "boolean") return null;
  return { state: a.state, message: a.message, cached: a.cached };
}

function improvementView(raw: unknown, id: string, request: Request) {
  const proposes = request.action === "preview" || request.action === "assess";
  const v = object(raw);
  if (!v || !text(v.skill, 300) || !owners(v.affected, proposes ? id : undefined, proposes && request.scope === "personal") ||
      !Array.isArray(v.suggestions) || v.suggestions.length > 128 ||
      !Array.isArray(v.active) || v.active.length > 128 ||
      (!proposes && v.suggestions.length !== 0)) return null;
  const assessment = v.assessment === undefined ? undefined : assessmentView(v.assessment);
  if (assessment === null) return null;
  const suggestions = [];
  for (const value of v.suggestions) {
    const s = object(value);
    if (!s || !["code", "configuration", "guidance", "intent", "approval", "review"].some((kind) => kind === s.kind) ||
        !text(s.title, 300) || !text(s.reason, 4000) || !text(s.change, 8000) ||
        !source(s.source) || !scope(s.scope) || !coordinates(s.line, s.hash) ||
        (s.token !== undefined && (!token(s.token) || s.kind !== "code")) ||
        (s.question !== undefined && !text(s.question, 4000)) ||
        (s.verification !== undefined && !text(s.verification, 4000)) ||
        (proposes && (s.scope !== request.scope || s.source !== request.source ||
          (request.line !== undefined && request.line !== s.line) || (request.hash !== undefined && request.hash !== s.hash)))) return null;
    const program = s.program === undefined ? undefined : programView(s.program);
    if (program === null || (program !== undefined && s.kind !== "code")) return null;
    suggestions.push({ kind: s.kind, title: s.title, reason: s.reason, change: s.change, source: s.source,
      line: s.line, hash: s.hash, scope: s.scope,
      ...(s.token === undefined ? {} : { token: s.token }), ...(s.question === undefined ? {} : { question: s.question }),
      ...(s.verification === undefined ? {} : { verification: s.verification }), ...(program === undefined ? {} : { program }) });
  }
  const active = [];
  const tokens = new Set<string>();
  for (const value of v.active) {
    const a = object(value);
    if (!a || !text(a.title, 300) || !scope(a.scope) || !token(a.token) ||
        !owners(a.affected, id, a.scope === "personal") || tokens.has(a.token)) return null;
    tokens.add(a.token);
    const drift = a.drift;
    if (drift !== undefined && (!Array.isArray(drift) || drift.length > 3 || new Set(drift).size !== drift.length ||
        !drift.every((value) => value === "skill-edited" || value === "skill-replaced" || value === "owners-changed"))) return null;
    active.push({ title: a.title, scope: a.scope, token: a.token, affected: a.affected, ...(drift === undefined ? {} : { drift }) });
  }
  if (!proposes) {
    const union = new Set(active.flatMap((item) => item.affected));
    if (v.affected.length !== union.size || v.affected.some((owner) => !union.has(owner))) return null;
    if (request.action === "apply" && !active.some((item) => item.token === request.token && item.scope === request.scope)) return null;
    if (request.action === "undo" && (request.token === undefined || tokens.has(request.token))) return null;
  }
  return { skill: v.skill, affected: v.affected, suggestions, active, ...(assessment ? { assessment } : {}) };
}

export function registerSkillImprovementRoute(app: Hono, deps: SkillWriteRouteDeps) {
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "body_too_large" }, 413) }));
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const reads = createCliReadLimiter();
  const assessments = createCliReadLimiter(1);

  app.post("/api/org/leads/:leadId/skill/improve", guard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const request = requestOf(await c.req.json().catch(() => null));
    if (request === null) return c.json({ error: "invalid_improvement" }, 400);
    const write = request.action === "apply" || request.action === "undo";
    const assess = request.action === "assess";
    const args = ["skill", "improve", id];
    const execute = () => run(deps.leadwrightCheckoutRoot, args, {
      leadsRoot: deps.leadsRoot,
      requiredCommandUsage: "skill improve <id> --stdin",
      timeoutMs: assess ? 180_000 : write ? 120_000 : 30_000,
      input: { improvement: request },
    });
    const limiter = assess ? assessments : reads;
    const slot = write ? { ok: true as const, value: await execute() } : await limiter.run(JSON.stringify([id, request]), execute);
    if (!slot.ok) return c.json({ error: "busy" }, 429);
    const outcome = slot.value;
    if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported") {
      return c.json({ error: "skill_improvement_unavailable" }, 503);
    }
    const answer = answerCliOutcome(c, outcome, args,
      (reply) => (reply.id === undefined || reply.id === id) && (!write || reply.changed === true)
        ? improvementView(reply.improvement, id, request) : null,
      { checkId: false, write, tag: "org-skill-improvement" });
    return answer.ok ? c.json(answer.value, 200) : answer.response;
  });
}
