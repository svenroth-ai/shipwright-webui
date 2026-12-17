import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";
import { isAbsolute, win32 } from "node:path";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import type { SkillWriteRouteDeps } from "./org-skill-write.js";
import { orgWriteGuard } from "./org-write-guard.js";

function record(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
const text = (v: unknown): v is string => typeof v === "string" && v.length <= 32768;
const list = (v: unknown) => Array.isArray(v) && v.every(text);
const rev = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function parse(raw: unknown) {
  if (!record(raw)) return null;
  const { action, revision, base, message } = raw;
  const n = Object.keys(raw).length;
  if (action === "read" && n === 1) return { action } as const;
  if (!rev(revision)) return null;
  if ((action === "save" || action === "discard") && n === 2) return { action, revision };
  if (action !== "turn" || !text(message) || !message.trim() || message.length > 1800 ||
      (base !== undefined && (!text(base) || !base.trim() || base.length > 1024)) ||
      n !== (base === undefined ? 3 : 4)) return null;
  return { action, revision, message, ...(base === undefined ? {} : { base }) };
}

function stepValid(s: unknown) {
  if (!record(s) || !text(s.name) || !record(s.config) || !record(s.transform)) return false;
  const { code, tests } = s.transform;
  return text(code) && Array.isArray(tests) && tests.length >= 2 &&
    tests.every(t => record(t) && text(t.input) && text(t.expected));
}

function view(raw: unknown, request: NonNullable<ReturnType<typeof parse>>) {
  if (!record(raw)) return null;
  const { revision, messages, base, plan, ready, folder, costUsd, audit } = raw;
  if (!rev(revision) || typeof ready !== "boolean" ||
      (request.revision !== undefined && revision <= request.revision) ||
      !Array.isArray(messages) || !messages.every(m => record(m) && (m.role === "user" || m.role === "assistant") && text(m.text)) ||
      (base !== undefined && !text(base)) ||
      (costUsd !== null && (typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd < 0))) return null;
  if (plan !== undefined && (!record(plan) || !text(plan.name) || !text(plan.intent) ||
      !list(plan.capabilities) || !list(plan.scenarios) || !list(plan.boundaries) ||
      !text(plan.instructions) || (plan.step !== undefined && !stepValid(plan.step)))) return null;
  if ((audit !== undefined && (!text(audit) || !audit.trim() || audit.length > 6000)) || (ready && (!plan || !audit)) || (request.action === "save" && !folder) ||
      (folder !== undefined && (!plan || !text(folder) || !(isAbsolute(folder) || win32.isAbsolute(folder))))) return null;
  return { revision, messages, base, plan, ready, folder, costUsd, audit };
}

export function registerSkillCreatorRoute(app: Hono, deps: SkillWriteRouteDeps) {
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 32768, onError: c => c.json({ error: "body_too_large" }, 413) }));
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  let busy = false;
  app.post("/api/org/skill-creator", guard, async c => {
    const request = parse(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: "invalid_creator" }, 400);
    if (busy) return c.json({ error: "creator_busy" }, 429);
    const args = ["skill", "creator"];
    busy = true;
    try {
      const outcome = await run(deps.leadwrightCheckoutRoot, args, {
        leadsRoot: deps.leadsRoot, requiredCommandUsage: "skill creator --stdin",
        timeoutMs: request.action === "turn" ? 255_000 : 60_000, input: { creator: request },
      });
      if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported")
        return c.json({ error: "skill_creator_unavailable" }, 503);
      const result = answerCliOutcome(c, outcome, args, reply => view(reply.creator, request),
        { checkId: false, write: request.action !== "read", tag: "org-skill-creator" });
      return result.ok ? c.json(result.value, 200, { "Cache-Control": "no-store" }) : result.response;
    } finally {
      busy = false;
    }
  });
}
