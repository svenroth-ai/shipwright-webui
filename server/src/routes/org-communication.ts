import { communicationContacts } from "./communication-contacts.js";
import type { Hono, MiddlewareHandler } from "hono";
import type { AssistantWizardRouteDeps } from "./org-assistant-wizard.js";
import { checkLeadwrightCliContract, type runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { readLeadwrightState } from "../core/leadwright-state-reader.js";

const path = "/api/org/assistants/:id/communication";
const usage = "state update <id> --group communication --if-match <rev> --stdin";
const valid = (id: unknown): id is string => typeof id === "string" && /^(?!you$)[a-z0-9][a-z0-9-]*$/.test(id);

function permissions(value: unknown, sender: string) {
  if (!value || typeof value !== "object") return null;
  const { enabled, recipients } = value as Record<string, unknown>;
  if (typeof enabled !== "boolean" || !Array.isArray(recipients) || recipients.length > 32 ||
      !recipients.every((id) => valid(id) && id !== sender) || new Set(recipients).size !== recipients.length) return null;
  return { enabled, recipients };
}

export function mountCommunication(app: Hono, deps: AssistantWizardRouteDeps, cap: MiddlewareHandler, write: typeof runLeadwrightOperatorCli) {
  const check = deps.checkContract ?? checkLeadwrightCliContract;
  let pending: ReturnType<typeof check> | undefined;
  app.get(path, deps.operatorGuard, async (c) => {
    if (c.req.header("x-shipwright-client") !== "wizard") return c.json({ error: "client_header_required" }, 403);
    c.header("Cache-Control", "no-store");
    const id = c.req.param("id");
    if (!valid(id)) return c.json({ error: "invalid_assistant_id" }, 400);
    const result = (deps.readState ?? readLeadwrightState)(deps.leadsRoot);
    if (!result.ok) return c.json({ error: "state_unavailable" }, 503);
    const all = result.state.assistants ?? {};
    const assistant = Object.hasOwn(all, id) ? all[id] : undefined;
    if (!assistant || assistant.status === "archived") return c.json({ error: "assistant_unavailable" }, 404);
    const access = assistant.communication === undefined ? { enabled: true, recipients: [] } : permissions(assistant.communication, id);
    if (!access) return c.json({ error: "permissions_unavailable" }, 503);
    pending ??= check(deps.leadwrightCheckoutRoot, { leadsRoot: deps.leadsRoot }).finally(() => { pending = undefined; });
    const contract = await pending;
    if (contract.kind !== "ok") return c.json({ error: "permissions_unavailable" }, 503);
    if (!Array.isArray(contract.reply.commands) || !contract.reply.commands.includes(usage)) {
      return c.json({ error: "command_unsupported" }, 501);
    }
    const people = Array.from(communicationContacts(all, id), ([id, name]) => ({ id, name }));
    // Never silently resubmit an invisible grant when an assistant has been archived.
    const recipients = access.recipients.filter((key) => people.some((p) => p.id === key));
    return c.json({ rev: assistant.rev, people, enabled: access.enabled, recipients });
  });
  app.post(path, cap, deps.operatorGuard, async (c) => {
    if (c.req.header("x-shipwright-client") !== "wizard") return c.json({ error: "client_header_required" }, 403);
    const id = c.req.param("id");
    const body: unknown = await c.req.json().catch(() => null);
    const access = valid(id) && permissions(body, id);
    const rev = (body as { rev?: unknown } | null)?.rev;
    if (!access || typeof rev !== "number" || !Number.isSafeInteger(rev) || rev < 1) return c.json({ error: "invalid_permissions" }, 400);
    const result = await write(deps.leadwrightCheckoutRoot, ["state", "update", id, "--group", "communication", "--if-match", String(rev)], {
      requiredCommandUsage: usage, leadsRoot: deps.leadsRoot, sdkSessionsPath: deps.sdkSessionsPath, input: { change: { communication: access } },
    });
    if (result.kind === "ok" && result.reply.id === id) return c.json({ saved: true });
    if (result.kind === "refused") return c.json({ error: "change_refused" }, 409);
    return c.json({ error: "unconfirmed", outcomeUnknown: true }, 502);
  });
}
