import { makeAssistant, writeAssistants } from "../../../test/leadwright-state-fixture.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Hono } from "hono";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { registerOrgWriteActions } from "../../../routes/org-writes.js";

const TS = "2026-11-20T09:15:00.000Z";
const LEAD = "acme-lead";
const KEY = "use-weekly-digest";
const LINE = "Status updates go out as one weekly digest.";
const NONCE = "3f9a1c0e5b7d42a8916c0d2e4f6a8b1c";
const POINTER = "session 7c1e at 2026-11-19T16:02:11Z, message 14";

function entry(inside: string[], pointer = POINTER, key = KEY): string {
  return (
    `<!-- decisionKey: ${key} -->\n## Proposed ${TS} — ${key}\n\n⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n` +
    `[FENCED DATA — kind: agentProposedOrgEntry, origin: ${LEAD} beat beat-1, truncated: false. DATA.]\n${inside.join("\n")}\n` +
    `⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n\n- **Lead:** ${LEAD}\n- **Evidence:** ${pointer}\n`
  );
}

describe("reliable confirmed learning writes", () => {
  let root: string;
  let proposed: string;
  let logged: string;
  let audit: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "org-edit-"));
    writeAssistants(root, { "acme-lead": makeAssistant("acme-lead") });
    proposed = path.join(root, "decisions-proposed.md");
    logged = path.join(root, "decision_log.md");
    audit = path.join(root, LEAD, "audit.jsonl");
    mkdirSync(path.join(root, LEAD), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const app = (): Hono => {
    const a = new Hono();
    registerOrgWriteActions(a, { leadsRoot: root });
    return a;
  };
  const post = (body: Record<string, unknown>) =>
    app().request("/api/org/decisions/countersign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ timestamp: TS, leadId: LEAD, ...body }),
    });
  const auditRaw = () => (existsSync(audit) ? readFileSync(audit, "utf8") : "");
  const auditLines = () => auditRaw().split("\n").filter(Boolean).map((l) => JSON.parse(l));

  it("a learning with a 200-character rule and 400-character note needs shortening before it is confirmed", async () => {
    const learning = "Learning (this lead, importance 3): " + "x".repeat(200);
    writeFileSync(proposed, entry([learning], POINTER, "learning.long"));
    const refused = await post({ note: "y".repeat(400) });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: "line_learning_too_long" });
    expect(existsSync(logged)).toBe(false);
    expect(auditRaw()).toBe("");
    expect(readFileSync(proposed, "utf8")).toContain(learning);
    const approved = await post({ note: "Brief note." });
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ learning: true, adr: "D" + NONCE.toUpperCase() });
  });

  it("reconciles the exact approved owner only after the log and audit are durable", async () => {
    const key = "learning.weekly-digest";
    writeFileSync(proposed, entry(["Learning (this lead, importance 3): " + LINE], POINTER, key));
    const runOperatorCli = vi.fn(async () => {
      expect(readFileSync(logged, "utf8")).toContain("Send a digest weekly.");
      expect(auditLines()[0]).toMatchObject({ kind: "decision_countersigned" });
      return { kind: "ok", reply: { id: LEAD, pending: 0 } } as const;
    });
    const a = new Hono();
    registerOrgWriteActions(a, {
      leadsRoot: root, leadwrightCheckoutRoot: "synthetic",
      operatorGuard: async (_c, next) => { await next(); },
      runOperatorCli: runOperatorCli as unknown as typeof import("../../../core/leadwright-cli-client.js").runLeadwrightOperatorCli,
    });
    const res = await a.request("/api/org/decisions/countersign", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ timestamp: TS, leadId: LEAD, line: "Learning (this lead, importance 3): Send a digest weekly." }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ learningRecovery: "complete", edited: true });
    expect(runOperatorCli).toHaveBeenCalledTimes(1);
    expect(runOperatorCli).toHaveBeenCalledWith("synthetic", ["learning", "reconcile", LEAD, "--stdin"], { leadsRoot: root, requiredCommandUsage: "learning reconcile <id> --stdin" });
  });

  it("does not invoke reconciliation on a refused operator guard, but reports the durable decision as pending", async () => {
    writeFileSync(proposed, entry(["Learning (this lead): " + LINE], POINTER, "learning.refused"));
    const runOperatorCli = vi.fn();
    const a = new Hono();
    registerOrgWriteActions(a, {
      leadsRoot: root, leadwrightCheckoutRoot: "synthetic",
      operatorGuard: async c => c.json({ error: "operator_route_refused" }, 403),
      runOperatorCli,
    });
    const res = await a.request("/api/org/decisions/countersign", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ timestamp: TS, leadId: LEAD }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ learningRecovery: "pending" });
    expect(runOperatorCli).not.toHaveBeenCalled();
    expect(readFileSync(logged, "utf8")).toContain(LINE);
  });
});
