import type { Context, Hono, MiddlewareHandler } from "hono";
import type { LeadwrightCliOutcome, runLeadwrightCli, runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";

const BASE = "/api/org/assistants/daemon";

export interface DaemonView {
  status: "stopped" | "running" | "unknown";
  transition?: "starting" | "stopping";
  startFailed?: true;
}

interface Control {
  checkout: string | undefined;
  leadsRoot: string;
  sdkSessionsPath: string;
  guard: MiddlewareHandler;
  read: typeof runLeadwrightCli;
  write: typeof runLeadwrightOperatorCli;
}

export function daemonView(outcome: LeadwrightCliOutcome): DaemonView {
  if (outcome.kind !== "ok") return { status: "unknown" };
  const { status, transition, startFailed } = outcome.reply;
  if (status !== "stopped" && status !== "running" && status !== "unknown") return { status: "unknown" };
  return { status,
    ...(status === "unknown" && (transition === "starting" || transition === "stopping") ? { transition } : {}),
    ...(status === "stopped" && startFailed === true ? { startFailed: true } : {}),
  };
}

export function mountDaemonControl(app: Hono, control: Control, cap: MiddlewareHandler): void {
  const options = { leadsRoot: control.leadsRoot, sdkSessionsPath: control.sdkSessionsPath };
  const answer = async (c: Context, action: "start" | "stop") => {
    if (c.req.header("x-shipwright-client") !== "wizard") return c.json({ error: "client_header_required" }, 403);
    const body: unknown = await c.req.json().catch(() => null);
    if (body === null || typeof body !== "object" || Object.keys(body).length !== (action === "stop" ? 1 : 0) ||
        (action === "stop" && (body as { confirm?: unknown }).confirm !== true)) return c.json({ error: "invalid_daemon_action" }, 400);
    return c.json(daemonView(await control.write(control.checkout, ["daemon", action], options)));
  };
  app.get(BASE, async (c) => c.json(daemonView(await control.read(control.checkout, ["daemon", "status"], options))));
  app.post(BASE + "/start", cap, control.guard, (c) => answer(c, "start"));
  app.post(BASE + "/stop", cap, control.guard, (c) => answer(c, "stop"));
}
