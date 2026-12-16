import { expect, it, vi } from "vitest";

import { refusal } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadwrightStateDoc, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { app, ASSISTANTS, leadsRoot, scripted, write } from "./org-assistant.fixtures.js";

const route = "/api/org/leads/planner/skill-overview";
const reply = {
  contractVersion: 2, ok: true, command: "skill overview", id: "planner", skill: "planner", baseline: "present",
  intent: { purpose: "Plan releases.", source: "written", confirmed: true, fingerprint: "private",
    capabilities: Array.from({ length: 7 }, (_, i) => ({ id: "CAP-" + (i + 1), name: "Plan release", text: "Check the notes." })),
    scenarios: [], non_goals: [{ id: "NG-1", text: "Never publish." }] },
};

// @covers FR-01.71
it("only runs skill overview and returns a bounded intent projection, without checker internals", async () => {
  write();
  const { runCli, calls } = scripted([{ stdout: reply, code: 0 }]);
  const result = await app({ runCli }).request(route);
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(calls.map(({ args }) => args.slice(1))).toEqual([["skill", "overview", "planner"]]);
  const view = await result.json();
  expect(view).toMatchObject({ skill: "planner", baseline: "present", capabilitiesExcerpt: true,
    intent: { purpose: "Plan releases.", source: "written", confirmed: true,
      nonGoals: [{ id: "NG-1", text: "Never publish." }] } });
  expect(view.intent.capabilities).toHaveLength(5);
  expect(view.intent).not.toHaveProperty("fingerprint");
});

// @covers FR-01.71
it.each([{ skill: "other" }, { id: "other" }, { baseline: "maybe" }, { intent: 7 }, { command: "skill show" }])(
  "refuses an invalid or mismatched answer: %o", async (wrong) => {
    write();
    const { runCli } = scripted([{ stdout: { ...reply, ...wrong }, code: 0 }]);
    expect((await app({ runCli }).request(route)).status).toBe(502);
  },
);

// @covers FR-01.71
it.each(["skill-check-root-unset", "skill-check-root-unusable"])("keeps the named checker failure %s without paths", async (reason) => {
  write();
  const { runCli } = scripted([{ stdout: { ...refusal("failed"), command: "skill overview",
    error: { code: "failed", message: "internal path", reason } }, code: 1 }]);
  const result = await app({ runCli }).request(route);
  const body = await result.json();
  expect(body).toMatchObject({ error: "leadwright_failed", reason });
  expect(body).not.toHaveProperty("message");
});

// @covers FR-01.71
it("drops an overview after the skill assignment changes and refuses a stale check before invoking it", async () => {
  write();
  const { runCli } = scripted([{ stdout: reply, code: 0 }]);
  const wrapped: typeof runCli = async (...args) => {
    const outcome = await runCli(...args);
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ ...ASSISTANTS, planner: { ...ASSISTANTS.planner, skill: "new-plan" } }));
    return outcome;
  };
  const stale = await app({ runCli: wrapped }).request(route);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: "assistant_skill_changed" });
  const check = vi.fn();
  const blocked = await app({ runCli: check }).request("/api/org/leads/planner/control-status?skill=planner");
  expect(blocked.status).toBe(409);
  expect(check).not.toHaveBeenCalled();
});
