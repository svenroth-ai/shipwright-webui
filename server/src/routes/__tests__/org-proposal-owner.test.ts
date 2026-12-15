import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { withDecisionsLock } from "../../external/org/decisions-lock.js";
import { makeAssistant, writeAssistants, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { createOrgApiRouter, type OrgApiRouterDeps } from "../org.js";

const leadId = "planner";
const timestamp = "2026-12-15T09:30:00.000Z";
const proposal = "## [" + timestamp + "] " + leadId + "\n- **Decision:** Keep the weekly summary short.\n";
let leadsRoot: string;

beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-proposal-owner-"));
  mkdirSync(path.join(leadsRoot, leadId));
  writeFileSync(path.join(leadsRoot, "decisions-proposed.md"), proposal);
  writeFileSync(path.join(leadsRoot, "decision_log.md"), "# Decision log\n");
});
afterEach(() => { rmSync(leadsRoot, { recursive: true, force: true }); });

function decide(action: "countersign" | "reject", deps: Partial<OrgApiRouterDeps> = {}, bodyLeadId = leadId) {
  return createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1", ...deps }).request("/api/org/decisions/" + action, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ timestamp, leadId: bodyLeadId }),
  });
}

describe("proposal ownership under the decision lock", () => {
  it.each(["countersign", "reject"] as const)("refuses %s for an unregistered owner even when a folder exists", async (action) => {
    writeAssistants(leadsRoot, { other: makeAssistant("other") });
    const res = await decide(action);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "lead_unknown", leadId });
    expect(readFileSync(path.join(leadsRoot, "decisions-proposed.md"), "utf8")).toBe(proposal);
    expect(readFileSync(path.join(leadsRoot, "decision_log.md"), "utf8")).toBe("# Decision log\n");
  });

  it.each(["countersign", "reject"] as const)("refuses %s for a different registered assistant at the same timestamp", async (action) => {
    writeAssistants(leadsRoot, { [leadId]: makeAssistant(leadId), other: makeAssistant("other") });
    mkdirSync(path.join(leadsRoot, "other"));
    const res = await decide(action, {}, "other");
    expect(res.status).toBe(404);
    expect(readFileSync(path.join(leadsRoot, "decisions-proposed.md"), "utf8")).toBe(proposal);
    expect(readFileSync(path.join(leadsRoot, "decision_log.md"), "utf8")).toBe("# Decision log\n");
    expect(readdirSync(path.join(leadsRoot, "other"))).toEqual([]);
    expect(readdirSync(path.join(leadsRoot, leadId))).toEqual([]);
  });

  it.each(["countersign", "reject"] as const)("refuses %s when ownership cannot be verified", async (action) => {
    writeLeadwrightState(leadsRoot, "{ broken");
    const res = await decide(action);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "decision_owner_registry_unavailable" });
    expect(readFileSync(path.join(leadsRoot, "decisions-proposed.md"), "utf8")).toBe(proposal);
  });

  it.each(["countersign", "reject"] as const)("checks ownership only after the %s lock is held", async (action) => {
    writeAssistants(leadsRoot, { [leadId]: makeAssistant(leadId) });
    const swapUnderLock: typeof withDecisionsLock = (deps, work) =>
      withDecisionsLock(deps, (ctx) => {
        writeAssistants(leadsRoot, {});
        return work(ctx);
      });
    expect((await decide(action, { withDecisionsLock: swapUnderLock })).status).toBe(404);
    expect(readFileSync(path.join(leadsRoot, "decisions-proposed.md"), "utf8")).toBe(proposal);
  });

  it.each([
    ["countersign", "active", "alreadyCountersigned"],
    ["countersign", "archived", "alreadyCountersigned"],
    ["reject", "active", "alreadyRejected"],
    ["reject", "archived", "alreadyRejected"],
  ] as const)("allows %s and a safe retry for an %s owner", async (action, status, retryFlag) => {
    writeAssistants(leadsRoot, {
      [leadId]: makeAssistant(leadId, status === "archived" ? { status, statusBeforeArchive: "active" } : { status }),
    });
    expect((await decide(action)).status).toBe(200);
    const auditPath = path.join(leadsRoot, leadId, "audit.jsonl");
    const firstAudit = readFileSync(auditPath, "utf8");
    const retry = await decide(action);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ [retryFlag]: true });
    expect(readFileSync(auditPath, "utf8")).toBe(firstAudit);
    expect(readFileSync(path.join(leadsRoot, "decisions-proposed.md"), "utf8")).toBe("");
  });
});
