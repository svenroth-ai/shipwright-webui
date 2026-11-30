/*
 * commit.test.ts — the legacy lead setup wizard's Finish is frozen
 * (assistant-sessions WU B2): both commit routes answer 409 "moved to
 * leadwright.json" and write nothing into the leads root.
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import { commitCore, registerCommitRoute } from "./commit.js";
import { registerLeadSetupWizardRoutes } from "../../routes/org-lead-setup-wizard.js";

const MOVED = { error: "moved_to_leadwright_json", message: "moved to leadwright.json" };
const BODY = JSON.stringify({ leadId: "new-lead", lead: { name: "New Lead" }, charterContent: "# New Lead" });

let leadsRoot: string | undefined;
afterEach(() => {
  if (leadsRoot) rmSync(leadsRoot, { recursive: true, force: true });
  leadsRoot = undefined;
});

describe("legacy lead commit — frozen (WU B2)", () => {
  // @covers FR-01.71
  it("commitCore answers 409 moved to leadwright.json", () => {
    expect(commitCore()).toEqual({ status: 409, body: MOVED });
  });

  // @covers FR-01.71
  it.each([
    ["the secret-gated route", "/api/external/org/leads/commit", (app: Hono, _root: string) => registerCommitRoute(app)],
    [
      "the browser route",
      "/api/org/leads/commit",
      (app: Hono, root: string) =>
        registerLeadSetupWizardRoutes(app, { leadsRoot: root, leadwrightCheckoutRoot: "/leadwright", webuiBaseUrl: "http://localhost:5173" }),
    ],
  ])("%s answers 409 and writes nothing into the leads root", async (_name, url, register) => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "wu-b2-commit-"));
    const app = new Hono();
    register(app, leadsRoot);
    const res = await app.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: BODY });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual(MOVED);
    expect(readdirSync(leadsRoot)).toEqual([]);
  });

  // @covers FR-01.71
  it("a malformed body still answers 409 (the body is never read)", async () => {
    const app = new Hono();
    registerCommitRoute(app);
    const res = await app.request("/api/external/org/leads/commit", { method: "POST", body: "not json{" });
    expect(res.status).toBe(409);
  });
});
