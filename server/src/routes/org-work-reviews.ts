import type { Hono, MiddlewareHandler } from "hono";
import { every } from "hono/combine";
import { bodyLimit } from "hono/body-limit";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { outputIntegrity, processPlanView, reviewRulesView, workView } from "../core/work-review-view.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { orgWriteGuard } from "./org-write-guard.js";
import { createCliReadLimiter } from "./org-cli-read-gate.js";
import { sharedSkillRefs, sharedSkillView } from "../core/shared-skill-view.js";
import { RECORD_KEY_RE } from "./org-approvals.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";

export interface WorkReviewsDeps {
  leadsRoot: string;
  honoHost: string;
  leadwrightCheckoutRoot?: string;
  operatorGuard: MiddlewareHandler;
  openSync?: LeadwrightStateReadDeps["openSync"];
  runOperatorCli?: typeof runLeadwrightOperatorCli;
}
export function registerWorkReviewsRoutes(app: Hono, deps: WorkReviewsDeps) {
  const guard = every(
    hostAllowlist(deps.honoHost),
    deps.operatorGuard,
    orgWriteGuard,
    bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: "body_too_large" }, 413) }),
  );
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const limiter = createCliReadLimiter();
  const readOptions = {
    leadsRoot: deps.leadsRoot,
    requiredWorkReviewsVersion: 1,
    requiredCommandUsage: "work show <assistant> --stdin",
  };
  app.post("/api/org/leads/:leadId/work", guard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const initial = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!initial.ok) {
      const failure = stateFailureResponse(initial);
      return c.json(failure.body, failure.status);
    }
    const initialRev = initial.state.assistants?.[id]?.rev;
    const args = ["work", "show", id];
    const slot = await limiter.run(`work:${id}`, () => run(deps.leadwrightCheckoutRoot, args, readOptions));
    if (!slot.ok) return c.json({ error: "leadwright_busy" }, 429);
    if (
      slot.value.kind === "not_configured" ||
      (slot.value.kind === "transport_failed" && slot.value.code === "command_unsupported")
    )
      return c.json({ error: "work_reviews_unavailable" }, 503);
    const result = answerCliOutcome(c, slot.value, args, (reply) => workView(reply.work), {
      checkId: false,
      privateInput: true,
      tag: "org-work-reviews",
    });
    if (!result.ok) return result.response;
    const current = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!current.ok) {
      const failure = stateFailureResponse(current);
      return c.json(failure.body, failure.status);
    }
    const assistant = current.state.assistants?.[id];
    if (!assistant || assistant.status === "archived") return c.json({ error: "unknown_lead" }, 403);
    if (assistant.rev !== initialRev) return c.json({ error: "conflict" }, 412);
    const reviewRules = reviewRulesView(assistant.reviewRules ?? []);
    if (!reviewRules) return c.json({ error: "leadwright_reply_invalid" }, 502);
    const workPlan =
      result.value.capabilities === undefined ? undefined : processPlanView(assistant.workPlan ?? []);
    if (workPlan === null) return c.json({ error: "leadwright_reply_invalid" }, 502);
    return c.json(
      { ...result.value, reviewRules, rev: assistant.rev, ...(workPlan !== undefined ? { workPlan } : {}) },
      200,
      { "Cache-Control": "no-store" },
    );
  });
  app.post("/api/org/leads/:leadId/work/rules", guard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      Object.keys(body).some((k) => k !== "rev" && k !== "reviewRules") ||
      !Number.isSafeInteger(body.rev) ||
      body.rev < 0
    )
      return c.json({ error: "invalid_review_rules" }, 400);
    const rules = reviewRulesView(body.reviewRules);
    if (!rules) return c.json({ error: "invalid_review_rules" }, 400);
    const args = ["state", "update", id, "--group", "reviews", "--if-match", String(body.rev)];
    const outcome = await run(deps.leadwrightCheckoutRoot, args, {
      leadsRoot: deps.leadsRoot,
      requiredWorkReviewsVersion: 1,
      requiredCommandUsage: "work show <assistant> --stdin",
      input: { change: { reviewRules: rules } },
    });
    const result = answerCliOutcome(
      c,
      outcome,
      args,
      (reply) => (typeof reply.changed === "boolean" ? { changed: reply.changed } : null),
      { write: true, privateInput: true, tag: "org-work-reviews" },
    );
    return result.ok ? c.json(result.value, 200) : result.response;
  });
  app.post("/api/org/leads/:leadId/work/plan", guard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      Object.keys(body).some((k) => k !== "rev" && k !== "workPlan") ||
      !Number.isSafeInteger(body.rev) ||
      body.rev < 0
    )
      return c.json({ error: "invalid_work_plan" }, 400);
    const workPlan = processPlanView(body.workPlan);
    if (!workPlan) return c.json({ error: "invalid_work_plan" }, 400);
    const args = ["state", "update", id, "--group", "plan", "--if-match", String(body.rev)];
    const outcome = await run(deps.leadwrightCheckoutRoot, args, {
      ...readOptions,
      requiredWorkPlanVersion: 1,
      input: { change: { workPlan } },
    });
    const result = answerCliOutcome(
      c,
      outcome,
      args,
      (reply) => (typeof reply.changed === "boolean" ? { changed: reply.changed } : null),
      { write: true, privateInput: true, tag: "org-work-plan" },
    );
    return result.ok ? c.json(result.value, 200) : result.response;
  });
  app.post("/api/org/items/:itemId/output-version", guard, async (c) => {
    const itemId = c.req.param("itemId");
    if (!RECORD_KEY_RE.test(itemId)) return c.json({ error: "invalid_item_id" }, 400);
    const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!read.ok) {
      const failure = stateFailureResponse(read);
      return c.json(failure.body, failure.status);
    }
    const item = read.state.items?.[itemId];
    if (
      !item ||
      !item.ref ||
      !["output_approval", "assistant_approval", "assistant_rejection"].includes(item.kind)
    )
      return c.json({ error: "unknown_output_item" }, 404);
    const expected = read.state.outputs?.[item.ref];
    if (!expected?.version) return c.json({ error: "output_version_unavailable" }, 503);
    const args = ["output", "status", item.ref];
    const slot = await limiter.run(`output:${item.ref}`, () =>
      run(deps.leadwrightCheckoutRoot, args, {
        leadsRoot: deps.leadsRoot,
        requiredOutputVersion: 1,
        requiredCommandUsage: "output status <id>",
      }),
    );
    if (!slot.ok) return c.json({ error: "leadwright_busy" }, 429);
    const result = answerCliOutcome(
      c,
      slot.value,
      args,
      (reply) => {
        const output = reply.output as Record<string, unknown> | undefined;
        const version = output?.version as Record<string, unknown> | undefined;
        const integrity = outputIntegrity(reply.integrity);
        if (
          !integrity ||
          !version ||
          version.sha256 !== expected.version!.sha256 ||
          version.kind !== expected.version!.kind ||
          version.bytes !== expected.version!.bytes ||
          typeof reply.usable !== "boolean"
        )
          return null;
        return { integrity, usable: reply.usable, sha256: expected.version!.sha256 };
      },
      { privateInput: true, tag: "org-output-version" },
    );
    return result.ok ? c.json(result.value, 200, { "Cache-Control": "no-store" }) : result.response;
  });
  const sharedOptions = {
    leadsRoot: deps.leadsRoot,
    requiredSharedSkillsVersion: 1,
    requiredCommandUsage: "skill shared [id] --stdin",
  };
  const readShared = async (c: Parameters<MiddlewareHandler>[0], id?: string) => {
    let rev: number | undefined;
    if (id) {
      const gate = requireChartLead(c, id, deps);
      if (!gate.ok) return gate.response;
      const state = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
      if (!state.ok) {
        const failure = stateFailureResponse(state);
        return c.json(failure.body, failure.status);
      }
      rev = state.state.assistants?.[id]?.rev;
      if (rev === undefined) return c.json({ error: "unknown_lead" }, 403);
    }
    const args = ["skill", "shared", ...(id ? [id] : [])];
    const slot = await limiter.run(`shared:${id ?? "new"}`, () =>
      run(deps.leadwrightCheckoutRoot, args, sharedOptions),
    );
    if (!slot.ok) return c.json({ error: "leadwright_busy" }, 429);
    if (
      slot.value.kind === "not_configured" ||
      (slot.value.kind === "transport_failed" && slot.value.code === "command_unsupported")
    )
      return c.json({ error: "shared_skills_unavailable" }, 503);
    const result = answerCliOutcome(c, slot.value, args, (reply) => sharedSkillView(reply.shared), {
      checkId: false,
      privateInput: true,
      tag: "org-shared-skills",
    });
    if (!result.ok) return result.response;
    if (id) {
      const latest = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
      if (!latest.ok) {
        const failure = stateFailureResponse(latest);
        return c.json(failure.body, failure.status);
      }
      if (latest.state.assistants?.[id]?.rev !== rev) return c.json({ error: "conflict" }, 412);
    }
    return c.json({ ...result.value, ...(rev === undefined ? {} : { rev }) }, 200, {
      "Cache-Control": "no-store",
    });
  };
  app.post("/api/org/skill-references", guard, (c) => readShared(c));
  app.post("/api/org/leads/:leadId/skill-references", guard, (c) => readShared(c, c.req.param("leadId")));
  app.post("/api/org/leads/:leadId/skill-references/save", guard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      Object.keys(body).some((k) => k !== "rev" && k !== "sharedSkills") ||
      !Number.isSafeInteger(body.rev) ||
      body.rev < 0
    )
      return c.json({ error: "invalid_shared_skills" }, 400);
    const sharedSkills = sharedSkillRefs(body.sharedSkills);
    if (!sharedSkills) return c.json({ error: "invalid_shared_skills" }, 400);
    const args = ["state", "update", id, "--group", "shared-skills", "--if-match", String(body.rev)];
    const outcome = await run(deps.leadwrightCheckoutRoot, args, {
      ...sharedOptions,
      input: { change: { sharedSkills } },
    });
    const result = answerCliOutcome(
      c,
      outcome,
      args,
      (reply) => (typeof reply.changed === "boolean" ? { changed: reply.changed } : null),
      { write: true, privateInput: true, tag: "org-shared-skills" },
    );
    return result.ok ? c.json(result.value, 200) : result.response;
  });
}
