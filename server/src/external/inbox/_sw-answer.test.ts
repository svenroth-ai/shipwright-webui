/*
 * The answer route of a Shipwright 2.0 question: the guard, the refusals and the
 * fresh status read. A stand-in runner; invented changes only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MiddlewareHandler } from "hono";
import { afterAll, describe, expect, it, vi } from "vitest";

import type { SwStatus } from "../../core/sw-status-reader.js";
import { createSwAnswerRouter, type SwAnswerRouterDeps } from "./_sw-answer.js";

const dir = mkdtempSync(path.join(tmpdir(), "sw-answer-"));
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const projects: Record<string, object> = {
  sw: { id: "sw", path: dir, settings: { shipwrightVersion: "2.0" } },
  old: { id: "old", path: dir, settings: {} },
};
const status = {
  schema_version: 1,
  changes: [{ id: "one", confirmation: { decision_id: "d", proposal: "p", delta_digest: "abc", unavailable: null } }],
} as unknown as SwStatus;
const pass: MiddlewareHandler = (_c, next) => next();
const body = { type: "confirm", decisionId: "d", digest: "abc" };

function app(over: Partial<SwAnswerRouterDeps> = {}) {
  const refresh = vi.fn(async () => {});
  const run = vi.fn(async () => {});
  const router = createSwAnswerRouter({
    getProjectById: (id) => projects[id],
    operatorGuard: pass,
    swReader: { read: () => ({ status, error: null }), refresh },
    swRunCommands: run,
    ...over,
  });
  const post = (url = "/api/external/inbox/sw/sw/one", payload: unknown = body) =>
    router.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  return { post, run, refresh };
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
  it("refuses a second answer while the first is being recorded", async () => {
    let done = () => {};
    const { post } = app({ swRunCommands: () => new Promise<void>((resolve) => (done = resolve)) });
    const first = post();
    await new Promise((r) => setTimeout(r, 20));
    expect((await post()).status).toBe(409);
    done();
    expect((await first).status).toBe(200);
  });
});
