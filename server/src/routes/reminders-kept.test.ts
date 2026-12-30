/*
 * The kept `due` answers: a triage write through the WebUI drops them, and the
 * production wiring reads them at start and keeps them current on a timer.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReminderDueResult } from "../core/reminder-cli-runner.js";
import { SWEEP_EVERY_MS } from "../core/reminder-due-cache.js";
import { createReminderRoutes } from "./reminders.js";
import { appendLine, makeHarness, TRIAGE_HEADER } from "./_triage-api-harness.js";

const answer = (n: number): ReminderDueResult => ({
  kind: "ok",
  storeKey: null,
  view: { contractVersion: 1, on: `read-${n}`, reminderCorruptLines: 0, triageError: null, items: [] },
});

function reminders(projectPath: string, extra: { keepWarm?: boolean } = {}) {
  const state = { calls: 0 };
  const project = { id: "proj-a", path: projectPath };
  const app = createReminderRoutes({
    projects: { getAll: () => [project], getById: () => project },
    runReminderDue: async () => answer(++state.calls),
    ...extra,
  });
  const on = async () => (await (await app.request("/api/reminders/proj-a/due")).json()).on;
  return { state, on };
}

describe("kept due answers", () => {
  it.each(["dismiss", "snooze", "amend", "promote"])("are read fresh after a triage %s through the WebUI", async (verb) => {
    const h = await makeHarness({
      runTriageCli: async (input) => ({ kind: "ok", operation: input.operation, item: { id: input.itemId } }),
    });
    try {
      writeFileSync(h.triagePath, `${TRIAGE_HEADER}\n${appendLine("trg-aaaa1111")}\n`);
      const { on } = reminders(path.dirname(path.dirname(h.triagePath)));
      expect(await on()).toBe("read-1");
      expect(await on()).toBe("read-1");
      const res = await h.app.request(`/api/triage/proj-a/${verb}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ triageId: "trg-aaaa1111", ...(verb === "amend" ? { title: "t" } : {}), ...(verb === "promote" ? { priority: "P2", domain: "d", tags: [] } : {}) }),
      });
      expect(res.status < 300 ? "" : await res.text()).toBe("");
      expect(await on()).toBe("read-2");
    } finally {
      h.cleanup();
    }
  });

  it("answers ?fresh=1 with a new read instead of the kept failure", async () => {
    let calls = 0;
    const project = { id: "proj-a", path: os.tmpdir() };
    const app = createReminderRoutes({
      projects: { getAll: () => [project], getById: () => project },
      runReminderDue: async () => (++calls === 1 ? { kind: "failed", reason: "boom" } : answer(calls)),
    });
    const get = async (query = "") => (await (await app.request(`/api/reminders/due${query}`)).json()).projects[0];
    expect((await get()).state).toBe("failed");
    expect((await get()).state).toBe("failed");
    expect((await get("?fresh=1")).on).toBe("read-2");
    expect((await get()).on).toBe("read-2");
  });

  describe("keepWarm", () => {
    const dirs: string[] = [];
    afterEach(() => {
      vi.useRealTimers();
      dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
    });

    it("reads every project at start and again, unasked, after a store file changed", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "Date"] });
      const root = mkdtempSync(path.join(os.tmpdir(), "warm-"));
      dirs.push(root);
      mkdirSync(path.join(root, ".shipwright"));
      const { state, on } = reminders(root, { keepWarm: true });
      await vi.waitFor(() => expect(state.calls).toBe(1));
      expect(await on()).toBe("read-1");
      writeFileSync(path.join(root, ".shipwright", "reminders.jsonl"), "{}\n");
      await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS);
      await vi.waitFor(() => expect(state.calls).toBe(2));
    });
  });
});
