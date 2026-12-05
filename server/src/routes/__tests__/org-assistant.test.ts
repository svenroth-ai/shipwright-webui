/*
 * org-assistant.test.ts — the assistant page's reads (assistant-sessions
 * WU 14B, AS-9): the page view from Leadwright's state file, and the two
 * CLI reads (`skill show`, `skill control-status`) through WU B2's client
 * with a scripted spawn. Every test writes into its own temp leadsRoot.
 */
import { describe, expect, it } from "vitest";
import { createOrgApiRouter } from "../org.js";
import { leadwrightStateDoc, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { ASSISTANTS, output, twelveFinished, leadsRoot, write, app } from "./org-assistant.fixtures.js";

describe("GET /api/org/leads/:leadId/page — the page view", () => {
  // @covers FR-01.71
  it("returns all twelve finished outputs newest first, without open ones or another assistant's", async () => {
    write(twelveFinished());
    const res = await app().request("/api/org/leads/planner/page");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.finished).toHaveLength(12);
    expect(body.finished.map((o: { id: string }) => o.id)).toEqual(["o12", "o11", "o10", "o9", "o8", "o7", "o6", "o5", "o4", "o3", "o2", "o1"]);
    expect(body.finished[5]).toMatchObject({ id: "o7", status: "rejected", reason: "too much video", ref: "plan-7.md" });
    expect(body.finishedError).toBeNull();
  });

  // @covers FR-01.71
  it("names the settings: stage, wake, approver, reports-to, manages, roots and budget", async () => {
    write();
    const planner = await (await app().request("/api/org/leads/planner/page")).json();
    expect(planner).toMatchObject({
      id: "planner",
      name: "Content planner",
      skill: "planner",
      reportsTo: null,
      manages: [{ id: "writer", name: "Content writer" }],
      stage: "proposes",
      status: "active",
      wake: { schedule: "0 * * * *", event: null, from: null },
      output: "planner output",
      approver: null,
      trustsApprover: false,
      approvedInARow: 0,
      readRoots: ["C:/content"],
      writeRoots: [],
      budgetUsd: 20,
      finished: [],
    });
    const writer = await (await app().request("/api/org/leads/writer/page")).json();
    expect(writer).toMatchObject({
      reportsTo: { id: "planner", name: "Content planner" },
      approver: { id: "planner", name: "Content planner" },
      trustsApprover: false,
      approvedInARow: null,
      wake: { schedule: null, event: "output_approved", from: { id: "planner", name: "Content planner" } },
      budgetUsd: null,
    });
  });

  // @covers FR-01.71
  it("trustsApprover is true only when the operator switched on trust for exactly this approver (WU 6)", async () => {
    const trusting = { ...ASSISTANTS, writer: { ...ASSISTANTS.writer, trustApprovals: { planner: true } } };
    writeLeadwrightState(leadsRoot, leadwrightStateDoc(trusting));
    const writer = await (await app().request("/api/org/leads/writer/page")).json();
    expect(writer.trustsApprover).toBe(true);
    // Trust recorded for someone who is not the current approver does not count; the operator as approver has none.
    const other = { ...ASSISTANTS, writer: { ...ASSISTANTS.writer, trustApprovals: { someone: true } } };
    writeLeadwrightState(leadsRoot, leadwrightStateDoc(other));
    expect((await (await app().request("/api/org/leads/writer/page")).json()).trustsApprover).toBe(false);
    expect((await (await app().request("/api/org/leads/planner/page")).json()).trustsApprover).toBe(false);
  });

  // @covers FR-01.80
  it("approvedInARow: five approved (Inbox, in-session, executing, done, failed) then a declined one reads 5 on a proposes assistant, null on acts", async () => {
    const decided = (day: number, kind: string, state: string, decidedBy: string, extra: Record<string, unknown> = {}) => ({
      rev: 2, kind, assistant: "planner", at: `2026-11-${String(day).padStart(2, "0")}T08:00:00Z`, state, decidedBy, ...extra,
    });
    const items = {
      i1: decided(1, "task_proposal", "declined", "you"),
      i2: decided(2, "task_proposal", "done", "you", { resultTaskId: "t-1" }),
      i3: decided(3, "watcher_answer", "failed", "operator-turn:t-9", { consentText: "yes" }),
      i4: decided(4, "message", "approved", "you"),
      i5: decided(5, "output_approval", "executing", "you"),
      i6: decided(6, "task_proposal", "approved", "operator-turn:t-12"),
    };
    writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), items });
    const planner = await (await app().request("/api/org/leads/planner/page")).json();
    expect(planner.approvedInARow).toBe(5);
    expect((await (await app().request("/api/org/leads/writer/page")).json()).approvedInARow).toBeNull();
  });

  // @covers FR-01.80
  it("approvedInARow is null when the items subtree is damaged, and the page still loads", async () => {
    writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), items: { bad: { rev: 1, kind: "nonsense" } } });
    const res = await app().request("/api/org/leads/planner/page");
    expect(res.status).toBe(200);
    expect((await res.json()).approvedInARow).toBeNull();
  });

  // @covers FR-01.71
  it("a damaged outputs subtree empties only What it finished; the page and the org chart still load", async () => {
    write({ bad: { rev: 1, assistant: "planner", name: "x", at: "yesterday", status: "approved" } });
    const res = await app().request("/api/org/leads/planner/page");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.finished).toEqual([]);
    expect(body.finishedError).toMatch(/outputs/);
    const chart = await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/org-chart");
    expect(chart.status).toBe(200);
  });

  // @covers FR-01.71
  it("refuses an archived or unknown assistant (403), a malformed id (400), and answers 404 leadwright_absent with no state file", async () => {
    expect((await app().request("/api/org/leads/planner/page")).status).toBe(404);
    expect(await (await app().request("/api/org/leads/planner/page")).json()).toEqual({ error: "leadwright_absent" });
    write();
    expect((await app().request("/api/org/leads/old/page")).status).toBe(403);
    expect((await app().request("/api/org/leads/nobody/page")).status).toBe(403);
    expect((await app().request("/api/org/leads/--config/page")).status).toBe(400);
  });

  // @covers FR-01.71
  it("is mounted on the /api/org router behind its host allowlist", async () => {
    write();
    expect((await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/leads/planner/page")).status).toBe(200);
    expect((await createOrgApiRouter({ leadsRoot, honoHost: "0.0.0.0" }).request("/api/org/leads/planner/page")).status).toBe(403);
  });
});
