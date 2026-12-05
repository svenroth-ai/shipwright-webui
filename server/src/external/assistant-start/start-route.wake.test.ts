/*
 * start-route.wake.test.ts — the start route for a wake task (wake-session
 * WU 4, FR-01.78): the version 2 launch-spec grammar, the row's kind, and the
 * verified caller. Same harness as start-route.test.ts; no process is started.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { LeadwrightCliOutcome } from "../../core/leadwright-cli-client.js";
import { makeLeadsFixture, specReply, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { BROWSER, TOKEN, harness as harnessFor } from "./start-route.test-fixtures.js";

let fx: LeadsFixture;
beforeEach(() => {
  fx = makeLeadsFixture();
});
afterEach(() => fx.cleanup());
const harness = (over: Parameters<typeof harnessFor>[1] = {}) => harnessFor(fx, over);
const wakeTask = { leadTaskKind: "wake" as const, projectId: "unassigned" };
const DAEMON = { "x-leadwright-daemon-token": TOKEN };
const reply = (overrides: Record<string, unknown>) => ({ kind: "ok", reply: specReply(fx, overrides) }) as LeadwrightCliOutcome;

describe("start route: a wake task", () => {
  // @covers FR-01.78
  it("starts a claimed wake task with the version 2 wake perimeter and answers kind wake", async () => {
    const h = harness({ task: wakeTask, reply: reply({ kind: "wake", permissionMode: "dontAsk" }) });
    const res = await h.post(DAEMON);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ started: true, kind: "wake", caller: "daemon" });
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.78
  it("refuses a wake row whose launch spec is another kind's perimeter, and starts nothing", async () => {
    const h = harness({ task: wakeTask, reply: reply({ kind: "task" }) });
    const res = await h.post(DAEMON);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("launch_spec_refused");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.78
  it("the operator's page cannot start a wake (the daemon owns the daily brake); a card still starts", async () => {
    const h = harness({ task: wakeTask, reply: reply({ kind: "wake", permissionMode: "dontAsk" }) });
    const res = await h.post(BROWSER);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("wake_start_daemon_only");
    expect(h.spawn).not.toHaveBeenCalled();
    expect((await harness().post(BROWSER)).status).toBe(200);
  });

  // @covers FR-01.78
  it("refuses a bare Bash grant (the contract version 1 grammar), and starts nothing", async () => {
    const h = harness({ reply: reply({ allowedTools: ["Bash", "Read"] }) });
    const res = await h.post(DAEMON);
    expect(res.status).toBe(409);
    expect(h.spawn).not.toHaveBeenCalled();
  });
});
