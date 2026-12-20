/*
 * A task whose earlier terminal may still run in the PTY host gets no assistant start beside it:
 * 409 terminal_still_running, nothing claimed, nothing spawned.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PtyCreateRefusedError, PtyStrandedError } from "../../terminal/pty-create-gate.js";
import { TASK_ID, makeLeadsFixture, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { TOKEN, harness as harnessFor } from "./start-route.test-fixtures.js";

let fx: LeadsFixture;
beforeEach(() => { fx = makeLeadsFixture(); });
afterEach(() => fx.cleanup());

// @covers FR-01.28
describe("start-in-terminal: a stranded task", () => {
  it("answers 409 terminal_still_running and starts nothing", async () => {
    const h = harnessFor(fx, { preflight: async () => { throw new PtyStrandedError(TASK_ID); } });
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "terminal_still_running", detail: expect.stringContaining("may still be running") });
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a chat that came up before the spawn answers 409 chat_session_running, not a 500", async () => {
    const h = harnessFor(fx, { spawnThrows: new PtyCreateRefusedError(TASK_ID, "chat_session_running") });
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "chat_session_running" });
  });

  // @covers FR-01.86
  it("a task shown as a chat (chat_view) answers 409 chat_view, not a 500", async () => {
    const h = harnessFor(fx, { spawnThrows: new PtyCreateRefusedError(TASK_ID, "chat_view") });
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "chat_view" });
  });

  it("an ordinary task is not delayed by the preflight", async () => {
    let asked = 0;
    const h = harnessFor(fx, { preflight: async () => { asked++; } });
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(200);
    expect(asked).toBe(1);
  });
});
