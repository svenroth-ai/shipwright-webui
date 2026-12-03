/*
 * org-exclusive.test.ts - one operator write per key (assistant-sessions WU 12, carry-over of WU 7 3f-bis): the key is
 * freed by the child's real end, not by the settled promise, and never held forever.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import { createExclusive, EXCLUSIVE_HOLD_CAP_MS, type CliLifecycle } from "../org-exclusive.js";
import type { LeadwrightCliOutcome } from "../../core/leadwright-cli-client.js";

const ok = { kind: "ok" } as unknown as LeadwrightCliOutcome;
const killed = { kind: "transport_failed", outcomeUnknown: true } as unknown as LeadwrightCliOutcome;
const refused = { kind: "transport_failed", outcomeUnknown: false } as unknown as LeadwrightCliOutcome;

function harness(cap?: number) {
  const exclusive = createExclusive(cap);
  const hono = new Hono();
  let run: (life: CliLifecycle) => Promise<Response> = async () => new Response("x");
  hono.post("/k", (c) => exclusive(c, "key", (life) => run(life)));
  return { call: () => hono.request("/k", { method: "POST" }), setRun: (r: typeof run) => (run = r) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createExclusive", () => {
  // @covers FR-01.71
  it("a second call while the first runs is 409 decision_in_progress; the key frees after a settled normal call", async () => {
    const h = harness();
    let finish!: () => void;
    h.setRun(async (life) => {
      await new Promise<void>((r) => (finish = r));
      life.onSettled(ok);
      return new Response("done");
    });
    const first = h.call();
    await vi.advanceTimersByTimeAsync(0);
    const second = await h.call();
    expect(second.status).toBe(409);
    finish();
    expect((await first).status).toBe(200);
    h.setRun(async (life) => {
      life.onSettled(ok);
      return new Response("again");
    });
    expect((await h.call()).status).toBe(200);
  });

  // @covers FR-01.71
  it("a killed child (transport_failed, outcome unknown) keeps the key until the child's end is reported", async () => {
    const h = harness();
    let closed!: () => void;
    h.setRun(async (life) => {
      closed = life.onClosed;
      life.onSettled(killed);
      return new Response("timeout", { status: 502 });
    });
    expect((await h.call()).status).toBe(502);
    expect((await h.call()).status).toBe(409); // the dying first child may still be writing
    closed();
    h.setRun(async (life) => {
      life.onSettled(ok);
      return new Response("fine");
    });
    expect((await h.call()).status).toBe(200);
  });

  // @covers FR-01.71
  it("a killed child that never reports its end frees the key at the hold cap", async () => {
    const h = harness();
    h.setRun(async (life) => {
      life.onSettled(killed);
      return new Response("timeout", { status: 502 });
    });
    await h.call();
    expect((await h.call()).status).toBe(409);
    await vi.advanceTimersByTimeAsync(EXCLUSIVE_HOLD_CAP_MS + 1);
    h.setRun(async (life) => {
      life.onSettled(ok);
      return new Response("fine");
    });
    expect((await h.call()).status).toBe(200);
  });

  // @covers FR-01.71
  it("a refusal that is certain, a run that never reached the CLI and a run that throws all free the key", async () => {
    const h = harness();
    h.setRun(async (life) => {
      life.onSettled(refused);
      return new Response("no", { status: 502 });
    });
    await h.call();
    h.setRun(async () => new Response("rejected before the CLI", { status: 400 }));
    expect((await h.call()).status).toBe(400);
    h.setRun(async () => {
      throw new Error("boom");
    });
    expect((await h.call()).status).toBe(500);
    h.setRun(async (life) => {
      life.onSettled(ok);
      return new Response("fine");
    });
    expect((await h.call()).status).toBe(200);
  });
});
