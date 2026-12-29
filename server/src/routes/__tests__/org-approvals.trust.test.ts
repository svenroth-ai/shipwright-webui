/*
 * org-approvals.trust.test.ts - trust cases of org-approvals.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { Hono } from "hono";
import { DAILY_NOTICE_ACK_USAGE } from "../org-daily-wake-brake.js";
import { registerAssistantItemsRoute } from "../org-approvals.js";
import { SECRET, contractReply, refusal } from "../../core/leadwright-cli-client.test-fixtures.js";
import { AT, output, item, leadsRoot, write, scripted, app, post, trustReply } from "./org-approvals.fixtures.js";

it("confirms rejection through the dedicated CLI verb and verifies the rejected output", async () => { // @covers FR-01.71
  write();
  const command = "item confirm-rejection";
  const { runOperatorCli, calls } = scripted([contractReply(), { stdout: {
    ok: true, contractVersion: 2, command, id: "review-1", kind: "assistant_rejection",
    item: { state: "approved" }, output: { status: "rejected" }, result: "rejected",
  }, code: 0 }]);
  const response = await post(app(runOperatorCli).hono, "/api/org/items/review-1/confirm-rejection", { rev: 1 });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ outputStatus: "rejected", result: "rejected" });
  expect(calls[1].args.slice(1)).toEqual(["item", "confirm-rejection", "review-1", "--if-match", "1", "--stdin"]);
});

describe("POST /api/org/leads/:leadId/trust — `leadwright state trust set|clear`", () => {
  // @covers FR-01.71
  it("switches trust on with fewer than 10 confirmed approvals: the warning is passed on and the call still succeeds", async () => {
    write();
    const warning = "only 3 approval(s) by 'planner' of 'writer' were confirmed unchanged (fewer than 10); trust is on anyway";
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: trustReply("state trust set", { warning }), code: 0 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "writer", approver: "planner", trusted: true, changed: true, confirmedUnchanged: 3, warning });
    expect(calls[1].args.slice(1)).toEqual(["state", "trust", "set", "writer", "--approver", "planner", "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
  });

  // @covers FR-01.71
  it("binds direct rejection trust to its own command and the displayed revision", async () => { // @covers FR-01.71
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: trustReply("state trust set", { command: "state trust-rejections set", confirmedUnchanged: 0 }), code: 0 }]);
    const route = app(runOperatorCli).hono;
    const url = "/api/org/leads/writer/trust-rejections";
    expect((await post(route, url, { approver: "planner", trusted: true })).status).toBe(400);
    expect(calls).toHaveLength(0);
    const response = await post(route, url, { approver: "planner", trusted: true, rev: 3 });
    expect(response.status).toBe(200);
    expect(calls[1].args.slice(1)).toEqual(["state", "trust-rejections", "set", "writer", "--approver", "planner", "--if-match", "3", "--stdin"]);
  });

  it("switches trust off: `state trust clear`, no warning", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: trustReply("state trust clear"), code: 0 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "writer", approver: "planner", trusted: false, changed: true, confirmedUnchanged: 3, warning: null });
    expect(calls[1].args.slice(1, 4)).toEqual(["state", "trust", "clear"]);
  });

  // @covers FR-01.71
  it("passes Leadwright's refusal on (the approver is not the assistant's approver) and refuses a malformed request or an unknown assistant before the CLI", async () => {
    write();
    const refused = { ...refusal("validation"), command: "state trust set", error: { code: "validation", message: "the approver of 'writer' is 'planner', not 'boss'" } };
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: refused, code: 3 }]);
    const { hono } = app(runOperatorCli);
    const res = await post(hono, "/api/org/leads/writer/trust", { approver: "boss", trusted: true });
    expect(res.status).toBe(422);
    expect((await res.json()).message).toContain("not 'boss'");
    const before = calls.length;
    for (const body of [{}, { approver: "you", trusted: true }, { approver: "../x", trusted: true }, { approver: "planner", trusted: "yes" }]) {
      expect((await post(hono, "/api/org/leads/writer/trust", body)).status).toBe(400);
    }
    expect((await post(hono, "/api/org/leads/ghost/trust", { approver: "planner", trusted: true })).status).toBe(403);
    expect((await post(hono, "/api/org/leads/old/trust", { approver: "planner", trusted: true })).status).toBe(403);
    expect(calls).toHaveLength(before);
  });
});

describe("GET /api/org/assistant-items — what waits for the operator", () => {
  function items() {
    const hono = new Hono();
    registerAssistantItemsRoute(hono, { leadsRoot });
    return hono;
  }

  // @covers FR-01.71
  it("lists an open item with its assistant and output; learning_fold, decided and gone items are left out", async () => {
    write({
      items: {
        "item-1": item(),
        "item-2": item({ kind: "assistant_approval", assistant: "writer", ref: "out-1", at: "2026-12-02T09:00:00Z", sessionTaskId: "task-9" }),
        "item-3": item({ kind: "learning_fold", ref: undefined }),
        "item-4": item({ state: "approved", decidedBy: "you" }),
        "item-5": item({ state: "gone" }),
        "item-6": item({ kind: "brake", assistant: "ghost", ref: undefined, reason: "3 rounds", at: "2026-12-02T11:00:00Z" }),
        "item-7": item({ kind: "card_proposal", ref: "card-1", at: "2026-12-02T12:00:00Z" }),
      },
    });
    const res = await items().request("/api/org/assistant-items");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items.map((i: { itemId: string }) => i.itemId)).toEqual(["item-2", "item-1", "item-6", "item-7"]);
    expect(body.items[1]).toEqual({
      itemId: "item-1",
      kind: "output_approval",
      assistantId: "planner",
      assistantName: "Content planner",
      at: AT,
      reason: null,
      outputName: "Content plan",
      sessionTaskId: null,
      messageText: null,
      messageToName: null,
      watcher: null, work: null,
      rev: 1,
      decidedBy: null,
      consentText: null,
    });
    expect(JSON.stringify(body)).not.toContain("plans/week-49.md"); // WU 14D: the output's ref (maybe a host path) stays on the server
    expect(body.items[0]).toMatchObject({ assistantId: "writer", sessionTaskId: "task-9", kind: "assistant_approval" });
    // An unknown assistant shows its id; a kind without an output names none.
    expect(body.items[2]).toMatchObject({ assistantName: "ghost", outputName: null, reason: "3 rounds" });
  });

  // @covers FR-01.71
  it("omits expired daily wake notices while keeping active and unrelated brakes", async () => {
    const old = new Date(); old.setDate(old.getDate() - 1);
    const today = new Date();
    const daily = (at: Date, limit: number) => {
      const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
      return item({ kind: "brake", ref: undefined, assistant: "planner", at: at.toISOString(), reason: limit === 20 ? `planner reached 20 wakes today (${day}); further wakes are skipped until local midnight` : `planner reached ${limit} wakes today (${day}); automatic starts pause until local midnight; eligible work stays pending` });
    };
    const typed = (at: Date) => {
      const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
      return { ...daily(at, 100), ref: `wake-day:${date}`, notice: true };
    };
    write({ items: { old: daily(old, 50), older: daily(old, 20), oldTyped: typed(old), active: daily(today, 100), activeTyped: typed(today), other: item({ kind: "brake", ref: undefined, at: old.toISOString(), reason: "3 rounds" }) } });
    const res = await items().request("/api/org/assistant-items");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items.map((i: { itemId: string }) => i.itemId)).toEqual(["other", "active", "activeTyped"]);
    expect(Date.parse(body.items[1].dailyWakeBrake.resumesAt)).toBeGreaterThan(today.getTime());
    expect(body.items[2].dailyWakeBrake).toEqual(body.items[1].dailyWakeBrake);
    expect(body.items[0].dailyWakeBrake).toBeUndefined();
  });

  // @covers FR-01.71
  it("no state file is 404 leadwright_absent (no Leadwright surface), a damaged items subtree is 502, never an empty list", async () => {
    const hono = items();
    const absent = await hono.request("/api/org/assistant-items");
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ error: "leadwright_absent" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    write({ items: { "item-1": { rev: 1, kind: "nonsense" } } });
    const broken = await hono.request("/api/org/assistant-items");
    expect(broken.status).toBe(502);
    expect((await broken.json()).error).toBe("leadwright_state_invalid");
    warn.mockRestore();
  });
});

// @covers FR-01.71
it("requires the new backend acknowledgement contract before deciding a daily notice", async () => {
  write({ items: { notice: item({ kind: "brake", ref: "wake-day:2026-12-02", notice: true }) } });
  const unsupported = scripted([contractReply()]);
  const unavailable = await post(app(unsupported.runOperatorCli).hono, "/api/org/items/notice/approve", { rev: 1 });
  expect(unavailable.status).not.toBe(200);
  expect(unsupported.calls).toHaveLength(1);
  const supported = scripted([{ stdout: { contractVersion: 2, ok: true, command: "contract", secretsContractVersion: 2, commands: [DAILY_NOTICE_ACK_USAGE] }, code: 0 }, { stdout: { ok: true, contractVersion: 2, command: "item approve", id: "notice", kind: "brake", item: { state: "approved" } }, code: 0 }]);
  const res = await post(app(supported.runOperatorCli).hono, "/api/org/items/notice/approve", { rev: 1 });
  expect(res.status).toBe(200);
  expect(supported.calls[1].args.slice(1)).toEqual(["item", "approve", "notice", "--if-match", "1", "--stdin"]);
  expect(await res.json()).toMatchObject({ kind: "brake", state: "approved", outputStatus: null });
});
