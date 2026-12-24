/*
 * routes/org-skill-write.ts — the operator saves an assistant's SKILL.md from
 * the assistant page (FR-01.81). The Command Center writes no skill file: the
 * skill folders, link checks, audit and skill check are Leadwright's.
 *
 *   POST /api/org/leads/:leadId/skill/write   body { skill, hash, text }
 *     `leadwright skill write <id> --if-match <hash> --stdin` with `{ text }`
 *     and the operator secret on stdin (`runLeadwrightOperatorCli`). `hash` is
 *     the one the editor loaded (`GET .../skill`), passed on unchanged; this
 *     server never recomputes it. `skill` is the name the editor loaded: when
 *     the assistant has another skill by now it is 409 `skill_changed` and
 *     nothing runs (two files with the same content would have the same hash).
 *     No path from the browser is ever used.
 *
 * Guards, mounted by `external-routes-wiring.ts` on the start router like the
 * other operator routes: host allowlist, the ONE operator-route guard,
 * `orgWriteGuard`, a body cap, then `requireChartLead`.
 *
 * Answers: 200 `SkillWriteView`; 412 `conflict` with `current { hash, text }`;
 * every other refusal as status, code and Leadwright's slug reason. The two
 * header refusals also carry Leadwright's sentence (it names the line, never
 * content or a path). `applied: true` on a failure means the file was written
 * and only the audit failed; `outcomeUnknown: true` means it may have been.
 * The deadline is long because the skill check runs the skill's own tests
 * inside the same call (Leadwright asks for at least 150 s).
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json` v2
 * (f67d6d6), `skill write`.
 */

import type { Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightOperatorCli, type LeadwrightCliOutcome } from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import { pickSkillMdCurrent, skillWriteView } from "../external/org/skill-write-view.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { orgWriteGuard } from "./org-write-guard.js";

/** Leadwright's content hash: SHA-256 of the file's bytes, lowercase hex. */
export const SKILL_HASH_RE = /^[0-9a-f]{64}$/;
export const SKILL_WRITE_TIMEOUT_MS = 180_000;
/** 128 KiB of SKILL.md at up to 6 bytes per character once JSON-escaped; Leadwright reads at most 1 MiB of stdin. */
export const SKILL_WRITE_BODY_MAX_BYTES = 800 * 1024;
/** Refusals whose message is built from the new text's header alone (no path, no file content). */
const BACKUP_USAGE = "skill backup <id> --stdin";
const HEADER_REASONS = new Set(["skill-frontmatter-invalid", "skill-name-changed"]);

export interface SkillWriteRouteDeps {
  leadsRoot: string;
  honoHost: string;
  leadwrightCheckoutRoot: string | undefined;
  /** The operator-route guard (`createOperatorRouteGuard`) with the shared audit sink. */
  operatorGuard: MiddlewareHandler;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** Test seam: the operator CLI call. */
  runOperatorCli?: typeof runLeadwrightOperatorCli;
}

function headerRefusal(outcome: LeadwrightCliOutcome): { reason: string; message: string } | null {
  if (outcome.kind !== "refused" || outcome.exit !== "validation") return null;
  const reason = outcome.reply.error?.reason;
  if (typeof reason !== "string" || !HEADER_REASONS.has(reason)) return null;
  return { reason, message: String(outcome.reply.error?.message ?? "").slice(0, 300) };
}

export function registerSkillWriteRoute(app: Hono, deps: SkillWriteRouteDeps): void {
  const capBody = bodyLimit({ maxSize: SKILL_WRITE_BODY_MAX_BYTES, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  const guards = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, capBody);
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;

  app.post("/api/org/leads/:leadId/skill/backup", every(
    hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard,
    bodyLimit({ maxSize: 2048, onError: (c) => c.json({ error: "body_too_large" }, 413) }),
  ), async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, deps);
    if (!gate.ok) return gate.response;
    const raw: unknown = await c.req.json().catch(() => null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return c.json({ error: "invalid_backup" }, 400);
    const body = raw as Record<string, unknown>;
    const { action, token } = body;
    const restore = action === "restore";
    if (restore ? Object.keys(body).length !== 2 || typeof token !== "string" || !SKILL_HASH_RE.test(token)
      : action !== "status" || Object.keys(body).length !== 1) return c.json({ error: "invalid_backup" }, 400);
    const args = ["skill", "backup", id];
    const outcome = await run(deps.leadwrightCheckoutRoot, args, {
      leadsRoot: deps.leadsRoot, requiredCommandUsage: BACKUP_USAGE, input: { backup: restore ? { action, token } : { action } },
      timeoutMs: restore ? 90_000 : 30_000,
    });
    if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported")
      return c.json({ error: "skill_backup_update_needed" }, 503);
    const result = answerCliOutcome(c, outcome.kind === "refused" && outcome.reply.error ? {
      ...outcome, reply: { ...outcome.reply, error: { ...outcome.reply.error, message: "Skill backup unavailable" } },
    } : outcome, args, (reply) => {
      const { skill, affected, backupDirectory, token } = reply;
      if (typeof skill !== "string" || !skill || skill.length > 300 || typeof backupDirectory !== "string" || !backupDirectory ||
          backupDirectory.length > 4096 || /[\r\n\0]/.test(backupDirectory) || !Array.isArray(affected) || affected.length > 512 || !affected.includes(id) ||
          new Set(affected).size !== affected.length || !affected.every((name) => typeof name === "string" && LEAD_ID_RE.test(name)) ||
          !(token === null || (!restore && typeof token === "string" && SKILL_HASH_RE.test(token)))) return null;
      return { skill, affected, backupDirectory, token };
    }, { tag: "org-skill-backup", write: restore });
    return result.ok ? c.json(result.value, 200, { "Cache-Control": "no-store" }) : result.response;
  });

  app.post("/api/org/leads/:leadId/skill/write", guards, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    const body = typeof raw === "object" && raw !== null ? (raw as { skill?: unknown; hash?: unknown; text?: unknown }) : {};
    if (typeof body.hash !== "string" || !SKILL_HASH_RE.test(body.hash)) return c.json({ error: "invalid_hash" }, 400);
    if (typeof body.text !== "string") return c.json({ error: "invalid_text" }, 400);
    if (typeof body.skill !== "string" || body.skill === "") return c.json({ error: "invalid_skill" }, 400);
    const state = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!state.ok) return c.json({ error: "invalid_state" }, 503);
    if ((state.state.assistants ?? {})[id]?.skill !== body.skill) return c.json({ error: "skill_changed" }, 409);

    const args = ["skill", "write", id, "--if-match", body.hash];
    const outcome = await run(deps.leadwrightCheckoutRoot, args, {
      leadsRoot: deps.leadsRoot,
      input: { text: body.text },
      requiredCommandUsage: BACKUP_USAGE,
      timeoutMs: SKILL_WRITE_TIMEOUT_MS,
    });
    if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported")
      return c.json({ error: "skill_backup_update_needed" }, 503);
    const header = headerRefusal(outcome);
    if (header !== null) return c.json({ error: "validation", ...header }, 422);
    const read = answerCliOutcome(c, outcome, args, skillWriteView, { tag: "org-skill-write", pickCurrent: pickSkillMdCurrent, write: true });
    return read.ok ? c.json(read.value, 200) : read.response;
  });
}
