/*
 * The answer route of a Shipwright 2.0 question: the guard, the refusals and the
 * fresh status read. A stand-in runner; invented changes only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MiddlewareHandler } from "hono";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createSwRunCommands, SwOutcomeUnknown, SwResumeFailed } from "../../core/sw-decide.js";
import { swConfirmAction } from "../../core/sw-inbox.js";
import type { SwStatus } from "../../core/sw-status-reader.js";
import { createSwAnswerRouter, type SwAnswerRouterDeps } from "./_sw-answer.js";

const dir = mkdtempSync(path.join(tmpdir(), "sw-answer-"));
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const projects: Record<string, object> = {
  sw: { id: "sw", path: dir, settings: { shipwrightVersion: "2.0" } },
  old: { id: "old", path: dir, settings: {} },
};
const card = { decision_id: "d", proposal: "p", delta_digest: "abc", unavailable: null };
const stop = (question: string) => ({
  question, answer_kind: "decision", unavailable: null,
  decision: { id: "two-answer", question, type: "engineering", affected: ["FR-01.01"] },
});
const statusWith = (question: string) =>
  ({ schema_version: 1, changes: [{ id: "one", confirmation: card }, { id: "two", question: stop(question) }] }) as unknown as SwStatus;
const status = statusWith("Which way?");
const pass: MiddlewareHandler = (_c, next) => next();
const body = swConfirmAction(card)!;
const answer = { type: "answer", decisionId: "two-answer", question: "Which way?", answer: "Left." };

function app(over: Partial<SwAnswerRouterDeps> = {}) {
  const refresh = vi.fn(async () => {});
  const run = vi.fn(async () => {});
  const goOn = vi.fn(async () => ({}));
  const router = createSwAnswerRouter({
    swContinue: goOn,
    getProjectById: (id) => projects[id],
    operatorGuard: pass,
    swReader: { read: () => ({ status, error: null }), refresh },
    swRunCommands: run,
    ...over,
  });
  const post = (url = "/api/external/inbox/sw/sw/one", payload: unknown = body) =>
    router.app.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  return { post, run, goOn, refresh, observe: router.observe };
}

describe("POST /api/external/inbox/sw/:projectId/:changeId", () => {
  // @covers FR-01.04
  it("runs the commands and answers after the status is read again", async () => {
    const { post, run, refresh } = app();
    expect(await (await post()).json()).toEqual({ ok: true });
    expect(run).toHaveBeenCalledWith(dir, "one", [expect.objectContaining({ args: ["-m", "sw", "decide", "one"] })]);
    expect(refresh).toHaveBeenCalledWith(dir);
  });

  // @covers FR-01.04
  it("lets the change go on after an answer, and says why nothing started without failing the answer", async () => {
    const { post, goOn } = app();
    expect(await (await post("/api/external/inbox/sw/sw/two", answer)).json()).toEqual({ ok: true });
    expect(goOn).toHaveBeenCalledWith({ id: "sw", path: dir }, "two", { onlyIfReady: true });
    goOn.mockResolvedValueOnce({ error: "A run is already working on this change." });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([200, { ok: true, notice: "A run is already working on this change." }]);
  });

  // @covers FR-01.04
  it("starts nothing for a refused answer, or while the change is being written to", async () => {
    const refused = app({
      swRunCommands: vi.fn(async () => {
        throw new Error("no");
      }),
    });
    await refused.post();
    const busy = app({ swBusy: new Set([`${dir}\0one`]) });
    expect((await busy.post()).status).toBe(409);
    expect(refused.goOn).not.toHaveBeenCalled();
    expect(busy.run).not.toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("shows a refusal of sw and does not retry it", async () => {
    const run = vi.fn(async () => {
      throw new Error("plan reviews are pending");
    });
    const { post } = app({ swRunCommands: run });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([409, { error: "plan reviews are pending" }]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.04
  it("says in its own words that the proposal moved on, so the card asks again", async () => {
    const { post } = app({ swRunCommands: vi.fn(async () => { throw new Error("Confirm the reviewed proposal against the current delta"); }) });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([409, { error: "The proposal has changed. Read it again and confirm." }]);
  });

  // @covers FR-01.04
  it("records nothing without the guard, outside 2.0, for a stale digest or a bad id", async () => {
    const unguarded = app({ operatorGuard: undefined });
    expect((await unguarded.post()).status).toBe(503);
    const { post, run } = app();
    expect((await post("/api/external/inbox/sw/old/one")).status).toBe(404);
    expect((await post(undefined, { ...body, digest: "old" })).status).toBe(409);
    expect((await post("/api/external/inbox/sw/sw/--help")).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
    expect(unguarded.run).not.toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("checks an answer against the status read now, not the one that was shown", async () => {
    let current = status;
    const swReader = { read: () => ({ status: current, error: null }), refresh: async () => void (current = statusWith("Another stop?")) };
    const { post, run } = app({ swReader });
    expect((await post("/api/external/inbox/sw/sw/two", answer)).status).toBe(409);
    const failed = app({ swReader: { read: () => ({ status, error: "boom" }), refresh: async () => {} } });
    expect((await failed.post("/api/external/inbox/sw/sw/two", answer)).status).toBe(409);
    expect(run).not.toHaveBeenCalled();
    expect(failed.run).not.toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("never records a second decision when only resume failed", async () => {
    const run = vi.fn(async () => {
      throw new SwResumeFailed("The decision is recorded, but resuming the change failed: x");
    });
    const { post } = app({ swRunCommands: run });
    const first = await post("/api/external/inbox/sw/sw/two", answer);
    expect(await first.json()).toMatchObject({ recorded: true });
    const second = await post("/api/external/inbox/sw/sw/two", answer);
    expect([second.status, await second.json()]).toEqual([409, expect.objectContaining({ recorded: true })]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.04
  it("forgets a recorded question once the Inbox no longer lists it", async () => {
    const run = vi.fn(async () => {
      throw new SwResumeFailed("x");
    });
    const { post, observe } = app({ swRunCommands: run });
    await post("/api/external/inbox/sw/sw/two", answer);
    observe([{ projectId: "sw", refId: "two", title: "Which way?" }]);
    await post("/api/external/inbox/sw/sw/two", answer);
    expect(run).toHaveBeenCalledTimes(1);
    observe([]);
    await post("/api/external/inbox/sw/sw/two", answer);
    expect(run).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.66
  it("has the task page read the change anew after a write", async () => {
    const expire = vi.fn();
    await app({ swChanges: { expire }, swRunCommands: vi.fn(async () => {}) }).post();
    expect(expire).toHaveBeenCalledWith(expect.any(String), "one");
  });

  // @covers FR-01.04
  it("reads the status once before the write", async () => {
    const read = vi.fn(() => ({ status, error: null }));
    const refresh = vi.fn(async () => {});
    const run = vi.fn(async () => {
      expect([refresh.mock.calls.length, read.mock.calls.length]).toEqual([1, 1]);
    });
    await app({ swReader: { read, refresh }, swRunCommands: run }).post();
    expect(run).toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("refuses a second answer while the first is being recorded", async () => {
    let done = () => {};
    const { post } = app({ swRunCommands: () => new Promise<void>((resolve) => (done = resolve)) });
    const first = post();
    await new Promise((r) => setTimeout(r, 20));
    expect((await post()).status).toBe(409);
    done();
    expect((await first).status).toBe(200);
  });

  // @covers FR-01.04
  it("passes the fingerprint of the shown text to sw, and only when the export has one", async () => {
    const marked = { ...card, confirmation_fingerprint: "f1" };
    const swReader = { read: () => ({ status: { schema_version: 1, changes: [{ id: "one", confirmation: marked }] } as unknown as SwStatus, error: null }), refresh: async () => {} };
    const run = vi.fn(async (..._args: unknown[]) => {});
    const { post } = app({ swReader, swRunCommands: run });
    expect((await post(undefined, body)).status).toBe(409); // shown before the export carried it
    expect((await post(undefined, { ...swConfirmAction(marked)!, fingerprint: "f0" })).status).toBe(409);
    expect((await post(undefined, swConfirmAction(marked))).status).toBe(200);
    const input = (calls: unknown[][]) => JSON.parse((calls[0][2] as Array<{ input: string }>)[0].input);
    expect(input(run.mock.calls)).toEqual({ id: "d", delta_digest: "abc", confirmation: true, confirmation_fingerprint: "f1" });
    const plain = app({ swRunCommands: run });
    run.mockClear();
    await plain.post();
    expect(input(run.mock.calls)).toEqual({ id: "d", delta_digest: "abc", confirmation: true });
  });

  // @covers FR-01.04
  it("records an answer no second time when an unfinished write turns out to be recorded", async () => {
    const asks = (id: string) => ({
      ...status,
      changes: [{ id: "two", question: { ...stop("Which way?"), decision: { ...stop("Which way?").decision, id } } }],
    }) as unknown as SwStatus;
    for (const [nextId, runs] of [["two-answer", 2], ["two-answer-2", 1]] as const) {
      let current = asks("two-answer");
      const run = vi.fn(async () => {
        current = asks(nextId);
        throw new SwOutcomeUnknown("did not finish");
      });
      const { post } = app({ swReader: { read: () => ({ status: current, error: null }), refresh: async () => {} }, swRunCommands: run });
      await post("/api/external/inbox/sw/sw/two", answer);
      const again = await post("/api/external/inbox/sw/sw/two", { ...answer, decisionId: nextId });
      expect(again.status).toBe(409);
      expect(run).toHaveBeenCalledTimes(runs);
      if (runs === 1) expect(await again.json()).toMatchObject({ recorded: true });
    }
  });

  // @covers FR-01.04
  it("says so when a write did not finish", async () => {
    const run = vi.fn(async () => {
      throw new SwOutcomeUnknown("did not finish");
    });
    expect(await (await app({ swRunCommands: run }).post()).json()).toEqual({ error: "did not finish", outcomeUnknown: true });
    const spawn = vi.fn(async (command: string) =>
      command === "git"
        ? { code: 0, stdout: "", stderr: "", spawnError: null, timedOut: false }
        : { code: 124, stdout: "", stderr: "", spawnError: "timeout", timedOut: true });
    await expect(createSwRunCommands(spawn as never)(dir, "one", [{ args: ["-m", "sw", "decide", "one"] }])).rejects.toBeInstanceOf(SwOutcomeUnknown);
  });
});
