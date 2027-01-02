/*
 * leadwright-cli-http.ts — maps a Leadwright CLI outcome to the HTTP answer a
 * route gives the browser (assistant-sessions WU B2). Moved verbatim out of
 * `leadwright-cli-client.ts` to keep that file under the 300-line ceiling;
 * the client re-exports it, so no import site changes.
 */
import type { LeadwrightCliOutcome, LeadwrightCliReply } from "./leadwright-cli-client.js";
import { configMismatchLog } from "./leadwright-cli-env.js";

export interface LeadwrightCliHttp {
  status: 200 | 403 | 404 | 409 | 412 | 422 | 500 | 502 | 503;
  body: Record<string, unknown>;
}

function message(reply: LeadwrightCliReply): string {
  // The secrets commands keep "error as text" (contract invocation notes).
  const error: unknown = reply.error;
  if (typeof error === "string") return error.slice(0, 500);
  return String(reply.error?.message ?? "").slice(0, 500);
}

/** Maps an outcome to the HTTP answer a route gives the browser. */
export function leadwrightCliHttp(outcome: LeadwrightCliOutcome): LeadwrightCliHttp {
  switch (outcome.kind) {
    case "ok":
      return { status: 200, body: outcome.reply };
    case "not_configured":
      return { status: 503, body: { error: "leadwright_not_configured" } };
    case "secret_unavailable":
      // The message names the secret file and the account: server log only.
      console.warn(`[leadwright-cli] operator secret unavailable: ${outcome.message}`);
      return { status: 503, body: { error: "operator_secret_unavailable", reason: outcome.reason } };
    case "contract_mismatch":
      return { status: 502, body: { error: "leadwright_contract_mismatch", expected: outcome.expected, actual: outcome.actual } };
    case "config_mismatch":
      // The reason names folders taken from the environment: neither the browser nor the log gets it.
      console.warn(`[leadwright-cli] ${configMismatchLog(outcome.code)}`);
      return { status: 409, body: { error: "leadwright_config_mismatch" } };
    case "transport_failed":
      if (outcome.missingFeature === "homeLayout") return { status: 502, body: { error: "leadwright_contract_mismatch", expected: 2, actual: null } };
      // The reason (stderr, paths) is neither answered nor logged; the code says which step failed.
      console.warn(`[leadwright-cli] the call failed (${outcome.code})${outcome.outcomeUnknown ? "; it may have run" : ""}`);
      return { status: 502, body: { error: "leadwright_transport_failed", outcomeUnknown: outcome.outcomeUnknown } };
    case "refused":
      break;
  }
  const { exit, reply } = outcome;
  const msg = message(reply);
  switch (exit) {
    case "conflict":
      return { status: 412, body: { error: "conflict", message: msg, current: reply.error?.current ?? null } };
    case "denied":
      return { status: 403, body: { error: "denied", message: msg } };
    case "validation":
      return { status: 422, body: { error: "validation", message: msg, problems: reply.error?.problems ?? [] } };
    case "notFound":
      return { status: 404, body: { error: "not_found", message: msg } };
    case "invalidState":
      return { status: 409, body: { error: "invalid_state", message: msg } };
    case "busy":
      // Lock contention: the same retryable 409 every multi-writer state file uses (CLAUDE.md DO-NOT #6).
      return { status: 409, body: { error: "busy", message: msg, retryable: true } };
    case "usage":
      return { status: 500, body: { error: "leadwright_usage", message: msg } };
    case "failed": {
      // Without the CLI's own `applied` the outcome is unknown ("re-read first").
      const error: unknown = reply.error;
      const said = typeof error === "object" && error !== null ? (error as { applied?: unknown }).applied : undefined;
      const applied = typeof said === "boolean" ? said : null;
      return { status: 502, body: { error: "leadwright_failed", message: msg, applied, outcomeUnknown: applied === null } };
    }
  }
}
