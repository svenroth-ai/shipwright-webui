import type { Hono, MiddlewareHandler } from "hono";
import type { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import type { AssistantWizardRouteDeps } from "./org-assistant-wizard.js";
import { destinations } from "./org-onboarding.js";

const BASE = "/api/org/assistants/session-messages";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const object = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const revisionOf = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const messageText = (v: unknown): v is string => typeof v === "string" && v.length <= 2000 && !!v.trim();

function preview(value: unknown) {
  const item = object(value);
  if (!item || typeof item.id !== "string" || !UUID.test(item.id) || !revisionOf(item.revision) ||
      typeof item.assistant !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(item.assistant) ||
      !messageText(item.text) || (item.delivery !== "unsent" && item.delivery !== "queued" &&
        item.delivery !== "handed-off" && item.delivery !== "acknowledged") || (item.state !== "draft" && item.state !== "rejected")) return null;
  const destination = destinations([item.destination])?.[0];
  const evidence = object(item.evidence);
  if (!destination || !evidence || typeof evidence.quote !== "string" || evidence.quote.length > 500 ||
      (evidence.provenance !== "operator-input" && evidence.provenance !== "work-outcome") ||
      (item.approvedAt !== undefined && (typeof item.approvedAt !== "string" || !Number.isFinite(Date.parse(item.approvedAt))))) return null;
  if (item.delivery === "queued" && (typeof item.pickupExpiresAt !== "string" || !Number.isFinite(Date.parse(item.pickupExpiresAt)))) return null;
  return { delivery: item.delivery, pickupExpiresAt: item.pickupExpiresAt, id: item.id, revision: item.revision, assistant: item.assistant, destination, text: item.text,
    quote: evidence.quote, provenance: evidence.provenance, approved: item.approvedAt !== undefined, rejected: item.state === "rejected" };
}

export function mountSessionMessages(app: Hono, deps: AssistantWizardRouteDeps, cap: MiddlewareHandler, operator: typeof runLeadwrightOperatorCli) {
  const opts = { leadsRoot: deps.leadsRoot, sdkSessionsPath: deps.sdkSessionsPath };
  app.get(BASE + "/pending", deps.operatorGuard, async (c) => {
    c.header("Cache-Control", "no-store");
    const history = c.req.query("history");
    if (history !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(history)) return c.json({ error: "invalid_assistant" }, 400);
    const proposals = [];
    const ids = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await operator(deps.leadwrightCheckoutRoot, ["session", "message-list"], {
        ...opts, requiredCommandUsage: "session message-list --stdin", input: { sessionMessage: { view: history ? "history" : "open", cursor } },
      });
      if (!cursor && (result.kind === "not_configured" || (result.kind === "transport_failed" && result.code === "command_unsupported"))) {
        return c.json({ proposals: [], supported: false });
      }
      if (result.kind !== "ok") return c.json({ error: "messages_unavailable" }, 503);
      const { proposals: rows, nextCursor } = result.reply;
      if (!Array.isArray(rows) || rows.length > 20 || ids.size + rows.length > 128) return c.json({ error: "messages_unavailable" }, 503);
      for (const row of rows) {
        const entry = preview(row);
        if (!entry || ids.has(entry.id) || Boolean(history) !== (entry.rejected || entry.delivery === "handed-off" || entry.delivery === "acknowledged")) {
          return c.json({ error: "messages_unavailable" }, 503);
        }
        ids.add(entry.id);
        proposals.push(entry);
      }
      if (nextCursor !== undefined && (typeof nextCursor !== "string" || rows.length === 0 || nextCursor !== proposals.at(-1)?.id)) {
        return c.json({ error: "messages_unavailable" }, 503);
      }
      cursor = nextCursor;
    } while (cursor);
    return c.json({ proposals: history ? proposals.filter((item) => item.assistant === history) : proposals, supported: true });
  });
  app.post(BASE + "/:assistant/access", cap, deps.operatorGuard, async (c) => {
    if (c.req.header("x-shipwright-client") !== "wizard") return c.json({ error: "client_header_required" }, 403);
    const id = c.req.param("assistant");
    const { revision, action, target, kind, maxPerDay } = object(await c.req.json().catch(() => null)) ?? {};
    if (!id || !/^(?!you$)[a-z0-9][a-z0-9-]*$/.test(id) || !revisionOf(revision) || typeof target !== "string" ||
        !/^(claude|codex):/.test(target) || !UUID.test(target.slice(target.indexOf(":") + 1)) ||
        (kind !== "connection" && kind !== "automation") ||
        (action !== "enable" && action !== "disable" && !(action === "status" && kind === "connection")) ||
        (kind === "automation" && action === "enable" ? !revisionOf(maxPerDay) || maxPerDay > 4 : maxPerDay !== undefined)) {
      return c.json({ error: "invalid_message_access" }, 400);
    }
    const verb = kind === "connection" ? "message-connect" : "message-automation";
    const sessionMessage = { revision, action, target, ...(maxPerDay === undefined ? {} : { maxPerDay }) };
    const result = await operator(deps.leadwrightCheckoutRoot, ["session", verb, id], {
      ...opts, requiredCommandUsage: "session " + verb + " <assistant> --stdin", input: { sessionMessage }, timeoutMs: 60_000,
    });
    if (result.kind === "refused") return c.json({ error: "message_access_refused" }, 409);
    if (result.kind === "ok" && result.reply.id === id && result.reply.target === target) {
      const enabled = kind === "connection" ? result.reply.configured : result.reply.enabled;
      if (typeof enabled === "boolean" && (action === "status" || enabled === (action === "enable"))) {
        return c.json({ enabled });
      }
    }
    return c.json({ error: "message_access_unconfirmed" }, 502);
  });
  app.post(BASE + "/:id/review", cap, deps.operatorGuard, async (c) => {
    if (c.req.header("x-shipwright-client") !== "wizard") return c.json({ error: "client_header_required" }, 403);
    const id = c.req.param("id");
    const { revision, action, text } = object(await c.req.json().catch(() => null)) ?? {};
    if (!id || !UUID.test(id) || !revisionOf(revision) || (action !== "approve" && action !== "reject" && action !== "edit" && action !== "queue") ||
        (action === "edit" ? !messageText(text) : text !== undefined)) return c.json({ error: "invalid_review" }, 400);
    const sessionMessage = action === "edit" ? { revision, action, text } : { revision, action };
    const result = await operator(deps.leadwrightCheckoutRoot, ["session", "message-review", id], {
      ...opts, requiredCommandUsage: "session message-review <id> --stdin", input: { sessionMessage }, timeoutMs: 60_000,
    });
    if (result.kind === "refused") return c.json({ error: "review_refused" }, 409);
    const updated = result.kind === "ok" ? preview(result.reply.proposal) : null;
    if (!updated || updated.id !== id || updated.delivery !== (action === "queue" ? "queued" : "unsent") || updated.revision !== revision + 1 || updated.approved !== (action === "approve" || action === "queue") ||
        updated.rejected !== (action === "reject") || (action === "edit" && updated.text !== text)) {
      return c.json({ error: "review_unconfirmed", outcomeUnknown: true }, 502);
    }
    return c.json({ saved: true });
  });
}
