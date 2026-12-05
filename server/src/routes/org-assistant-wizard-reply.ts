/*
 * routes/org-assistant-wizard-reply.ts - how the wizard routes answer a Leadwright call (split out of
 * org-assistant-wizard.ts): a refusal or failure as a status + error code, a readable reply as its view.
 */
import type { Context } from "hono";

import { leadwrightCliHttp, type LeadwrightCliOutcome, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";

export const REASON_SLUG = /^[a-z0-9-]{1,64}$/;

/** The browser's answer for a call that did not end in a usable reply; `keepValidationMessage` is set for the two writes (create, check-task create). */
export function failure(c: Context, label: string, outcome: Exclude<LeadwrightCliOutcome, { kind: "ok" }>, keepValidationMessage = false): Response {
  const http = leadwrightCliHttp(outcome);
  if (outcome.kind === "refused") {
    console.warn(`[assistant-wizard] leadwright ${label} refused (${outcome.exit}): ${String(outcome.reply.error?.message ?? "").slice(0, 300)}`);
    const raw = outcome.reply.error?.reason;
    const reason = typeof raw === "string" && REASON_SLUG.test(raw) ? raw : undefined;
    const keep = keepValidationMessage && outcome.exit === "validation";
    const b = http.body as { applied?: unknown; outcomeUnknown?: unknown; retryable?: unknown };
    const signals = {
      // A write Leadwright failed without saying whether it applied: the browser must not invite a blind retry.
      ...(keepValidationMessage && outcome.exit === "failed" ? { applied: b.applied ?? null, outcomeUnknown: b.outcomeUnknown ?? true } : {}),
      ...(outcome.exit === "busy" ? { retryable: true } : {}),
    };
    const body = { error: http.body.error, ...(reason ? { reason } : {}), ...(keep ? { message: http.body.message } : {}), ...signals };
    return c.json(body, http.status);
  }
  // Only fixed fields reach the browser (a mismatch's `actual` comes unchecked from the CLI's stdout).
  const b = http.body as { outcomeUnknown?: unknown };
  const unknown = b.outcomeUnknown === true || (keepValidationMessage && outcome.kind === "contract_mismatch");
  if (outcome.kind === "contract_mismatch") console.warn(`[assistant-wizard] leadwright ${label}: contract mismatch`);
  return c.json({ error: http.body.error, ...(unknown ? { outcomeUnknown: true } : {}) }, http.status);
}

export function projected<T>(c: Context, label: string, outcome: LeadwrightCliOutcome, pick: (r: LeadwrightCliReply) => T | null, write = false): Response {
  if (outcome.kind !== "ok") return failure(c, label, outcome, write);
  const view = pick(outcome.reply);
  if (view === null) {
    console.warn(`[assistant-wizard] leadwright ${label} gave an unexpected reply`);
    // A write Leadwright answered `ok` to has happened; only its reply is unreadable.
    return c.json({ error: "leadwright_reply_invalid", ...(write ? { outcomeUnknown: true } : {}) }, 502);
  }
  return c.json(view, 200);
}
