/*
 * org-assistant-wizard.fixtures.ts - the shared setup of org-assistant-wizard.test and its split-off parts (pure move, nothing edited).
 */
import { describe, it, vi } from "vitest";
import type { LeadwrightCliOutcome, LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import type { LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import { createOperatorRouteGuard } from "../lib/operator-route-guard.js";
import { WIZARD_CLIENT_HEADER, createAssistantWizardRouter, type AssistantWizardRouteDeps } from "./org-assistant-wizard.js";

export const ORIGIN = "http://localhost:5173";
export const SAME_ORIGIN = { origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json" };
export const PRESENT: LeadwrightStateResult = { ok: true, state: { schemaVersion: 1, assistants: {} } } as unknown as LeadwrightStateResult;
export const ABSENT: LeadwrightStateResult = { ok: false, reason: "absent" };
export const BROKEN: LeadwrightStateResult = { ok: false, reason: "invalid", detail: "/assistants/x: is required" };

export const ok = (reply: Record<string, unknown>): LeadwrightCliOutcome => ({ kind: "ok", reply: { contractVersion: 2, ok: true, command: null, ...reply } as LeadwrightCliReply });

export const INTENT = {
  purpose: "Plans our content every week from the topics we already have.",
  capabilities: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `CAP-${n}`, name: `Cap ${n}`, text: `does ${n}`, status: "assumption" })),
  scenarios: [{ id: "SCN-1", text: "Monday 08:00, it plans the week", caps: ["CAP-1"] }],
  non_goals: [{ id: "NG-1", text: "Publish anything", status: "assumption" }, { id: "bogus", text: "dropped" }],
};

export function setup(over: Partial<AssistantWizardRouteDeps> = {}) {
  const runCli = vi.fn(async (_root: string | undefined, _args: string[], _opts?: unknown): Promise<LeadwrightCliOutcome> => ok({}));
  const runOperatorCli = vi.fn(async (_root: string | undefined, _args: string[], _opts?: unknown): Promise<LeadwrightCliOutcome> => ok({}));
  const checkContract = vi.fn(async (): Promise<LeadwrightCliOutcome> => ok({ command: "contract" }));
  const policy = { mode: "loopback" as const, isAllowed: (o: string | null) => o === ORIGIN, isOwnOrigin: (o: string) => o === ORIGIN, describe: () => "test" };
  const deps: AssistantWizardRouteDeps = {
    honoHost: "127.0.0.1",
    leadsRoot: "C:/leads-test",
    leadwrightCheckoutRoot: "C:/lw",
    sdkSessionsPath: "C:/data/sdk-sessions.json",
    operatorGuard: createOperatorRouteGuard({ policy: policy as never, audit: () => {} }),
    readState: () => PRESENT,
    runCli: runCli as never,
    runOperatorCli: runOperatorCli as never,
    checkContract: checkContract as never,
    ...over,
  };
  const router = createAssistantWizardRouter(deps);
  const app = {
    request: (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (!headers.has(WIZARD_CLIENT_HEADER)) headers.set(WIZARD_CLIENT_HEADER, "wizard");
      if (!headers.has("host")) headers.set("host", "localhost:5173");
      return router.request(url, { ...init, headers }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } });
    },
  };
  return { app, router, runCli, runOperatorCli, checkContract };
}

export const post = (body: unknown, headers: Record<string, string> = SAME_ORIGIN) => ({ method: "POST", headers, body: JSON.stringify(body) });
