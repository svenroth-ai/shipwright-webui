/*
 * The task page of a 2.0 change after a run of this server ended: what was read
 * while it ran is old, so it is read again at once. Invented change only.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSwChangeReader } from "../../core/sw-change-reader.js";
import { swRunFolder } from "../../core/sw-last-run.js";
import { createSwTaskRouter } from "./routes.js";

const ID = "invented-change";
const running = { schema_version: 1, id: ID, intent: "Invented", next_step: "review-cross", run_active: true, stop: null };
const stopped = {
  ...running,
  next_step: "stop",
  run_active: false,
  stop: "Held",
  question: { question: "Held", answer_kind: "resume" },
};

let dir = "";
beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), "sw-ended-page-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the task page once the run here has ended", () => {
  // @covers FR-01.01
  it("reads the change again at once and shows the stop with Resume", async () => {
    let answer: object = running;
    let reads = 0;
    let clock = Date.parse("2027-01-02T10:25:50Z");
    const changes = createSwChangeReader({ now: () => clock, run: async () => (reads++, JSON.stringify(answer)) });
    const router = createSwTaskRouter({
      operatorGuard: (_c, next) => next(),
      getProjectById: () => ({ id: "p1", name: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }),
      status: { read: () => ({ status: { schema_version: 1, changes: [running] as never }, error: null }) },
      changes,
      dataDir: dir,
      hasEntry: () => true,
    });
    const page = async () => ((await (await router.request(`/api/external/tasks/sw:p1:${ID}`)).json()) as { task: Record<string, unknown> }).task;
    const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

    await page();
    await settled();
    expect(await page()).toMatchObject({ state: "active", swResume: false });
    expect(reads).toBe(1);

    // The loop stops and ends two seconds later, well inside the pause between two reads.
    answer = stopped;
    const folder = path.join(swRunFolder(dir, "p1", ID), "2027-01-02T10-25-00-000Z");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "output.log"), "");
    writeFileSync(path.join(folder, "exit.json"), JSON.stringify({ code: 3, endedAt: "2027-01-02T10:25:51Z" }));
    clock += 2_000;

    expect(await page()).toMatchObject({ swReading: true });
    await settled();
    expect(await page()).toMatchObject({ state: "idle", taskStateId: "blocked", swResume: true });
    expect(reads).toBe(2);
    await page();
    await settled();
    expect(reads).toBe(2);
  });
});
