/*
 * routes/org-learning-lines.ts — edit and remove one learnings line from the
 * assistant page (assistant-sessions WU 14C; AS-11, brief 5b). The learnings
 * file belongs to Leadwright: the page changes it only through the CLI, with
 * the operator secret on stdin, so nothing in this server writes under the
 * leads folder for a learning any more (`__tests__/no-leadsroot-file-put.test.ts`).
 *
 *   POST /api/org/leads/:leadId/learnings/edit    body { line, hash, text }
 *     `leadwright learning edit <id> --line <n> --if-match <hash>` with
 *     `{ text }` and the secret on stdin. `text` is the line's new words only;
 *     Leadwright keeps date, tags and pointer and checks the finished line.
 *   POST /api/org/leads/:leadId/learnings/remove  body { line, hash }
 *     `leadwright learning remove <id> --line <n> --if-match <hash>`.
 *
 * `hash` is the line's hash from the list the operator saw. A line that
 * changed since (or a shifted number) is Leadwright's conflict, exit 4: 412
 * `{ error: "conflict", current }` with the lines as they are now, so the
 * page shows them at once. The answer to a success is the list after the
 * change. The audit entry (`cli_write`, caller operator) is Leadwright's; the
 * operator-route guard writes the server's own entry for the request.
 *
 * Guards, in the order of the fold and approval routes (so every refusal a
 * caller can provoke is audited): host allowlist, the operator-route guard
 * (a trusted same-origin browser request), then `orgWriteGuard` (JSON, not
 * cross-site). Mounted on the start router by `external-routes-wiring.ts`,
 * which builds the ONE operator guard and audit sink.
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json` v1
 * (origin/main 0acb422), `learning edit|remove`; exit 4 conflict (`current` =
 * `{ lines, unfolded, listHash }`), 3 validation, 5 denied, 8 busy.
 */

import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import { LEARNING_ANSWER, LIST_HASH_RE, pickLearningList, type LearningFoldRouterDeps } from "./org-learnings.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { orgWriteGuard } from "./org-write-guard.js";

/** The new words of one line: the whole line is capped at 600 characters by Leadwright, which checks the finished line. */
export const LEARNING_TEXT_MAX = 600;
const LINE_MAX = 9_999_999;

function isLineNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= LINE_MAX;
}

/** 600 code points at up to 4 bytes, plus the line number, the hash and the JSON around them. */
const BODY_MAX_BYTES = 4 * 1024;

export function registerLearningLineRoutes(app: Hono, deps: LearningFoldRouterDeps): void {
  // The text cap is checked after parsing, so the body is capped first (the sibling operator routes do the same).
  const capBody = bodyLimit({ maxSize: BODY_MAX_BYTES, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  const guards = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, capBody);
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;

  for (const verb of ["edit", "remove"] as const) {
    app.post(`/api/org/leads/:leadId/learnings/${verb}`, guards, async (c) => {
      const id = c.req.param("leadId");
      const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
      if (!gate.ok) return gate.response;
      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return c.json({ error: "invalid_body" }, 400);
      }
      const body = typeof raw === "object" && raw !== null ? (raw as { line?: unknown; hash?: unknown; text?: unknown }) : {};
      if (!isLineNumber(body.line)) return c.json({ error: "invalid_line" }, 400);
      if (typeof body.hash !== "string" || !LIST_HASH_RE.test(body.hash)) return c.json({ error: "invalid_hash" }, 400);
      let input: Record<string, unknown> | undefined;
      if (verb === "edit") {
        // Leadwright checks the words (one line, no hidden characters, the finished line within its cap); only the size is bounded here.
        if (typeof body.text !== "string" || body.text.trim() === "" || [...body.text].length > LEARNING_TEXT_MAX) return c.json({ error: "invalid_text" }, 400);
        input = { text: body.text };
      }
      const args = ["learning", verb, id, "--line", String(body.line), "--if-match", body.hash];
      const outcome = await run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot, ...(input !== undefined ? { input } : {}) });
      const read = answerCliOutcome(c, outcome, args, pickLearningList, { ...LEARNING_ANSWER, write: true });
      return read.ok ? c.json(read.value, 200) : read.response;
    });
  }
}
