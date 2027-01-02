/* "Read again" of a 2.0 change (FR-01.01): answered at once, one `sw status` at a time. Invented values only. */
import { describe, expect, it, vi } from "vitest";

import { createSwChangeReader } from "../../core/sw-change-reader.js";
import { swBusyKey } from "../../core/sw-busy.js";
import { createSwStartRouter } from "./routes.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const change = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const setup = (busy = new Set<string>()) => {
  const answers: Array<{ ok: (out: string) => void; fail: (err: Error) => void }> = [];
  const run = vi.fn((_cwd: string, _id: string) => new Promise<string>((ok, fail) => void answers.push({ ok, fail })));
  const changes = createSwChangeReader({ run });
  const app = createSwStartRouter({ busy, changes, operatorGuard: (_c, next) => next(), hasEntry: () => true,
    getProjectById: (id) => (id === "p1" ? (project as never) : ({ id, path: "/o" } as never)) });
  const read = (id = "p1") => app.request(`/api/external/projects/${id}/sw-changes/a-button/read`, { method: "POST" });
  return { run, changes, answers, read };
};

describe("POST .../sw-changes/:changeId/read", () => {
  // @covers FR-01.01
  it("answers before sw does, and two clicks start one process", async () => {
    const { run, changes, answers, read } = setup();
    expect((await read()).status).toBe(202);
    expect((await read()).status).toBe(202);
    expect(run).toHaveBeenCalledTimes(1);
    expect(changes.asked!("/p", "a-button")).toEqual({ reading: true, error: null });
    answers[0].ok(JSON.stringify(change));
    await settle();
    expect(changes.asked!("/p", "a-button")).toEqual({ reading: false, error: null });
    expect(changes.peek!("/p", "a-button")).toMatchObject({ next_step: "plan" });
  });

  // @covers FR-01.01
  it("joins a read that is already running", async () => {
    const { run, changes, read } = setup();
    changes.read("/p", "a-button");
    await read();
    expect(run).toHaveBeenCalledTimes(1);
    expect(changes.asked!("/p", "a-button").reading).toBe(true);
  });

  // @covers FR-01.01
  it("keeps why the read failed", async () => {
    const { changes, answers, read } = setup();
    await read();
    answers[0].fail(new Error("GitHub cannot be read"));
    await settle();
    expect(changes.asked!("/p", "a-button")).toEqual({ reading: false, error: "GitHub cannot be read" });
  });

  // @covers FR-01.01
  it("starts nothing while a write holds the change, nor for a 1.0 project", async () => {
    const { run, read } = setup(new Set([swBusyKey("/p", "a-button")]));
    expect((await read()).status).toBe(202);
    expect((await read("old")).status).toBe(404);
    expect(run).not.toHaveBeenCalled();
  });
});
