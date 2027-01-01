/* "Resume" and "Stop run" on a 2.0 board card (FR-01.01). */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { SwTaskCard } from "../../core/sw-board.js";
import type { SwStatusReader } from "../../core/sw-status-reader.js";
import { withSwCardActions } from "./sw-card-actions.js";

const base = { next_step: "implement", stop: null, reason: null, open_decisions: [], unavailable: null, delivery: { status: "not delivered" } };
const changes = [
  { ...base, id: "running", run_active: true },
  { ...base, id: "idle", run_active: false },
  { ...base, id: "resumable", run_active: false, next_step: "stop", question: { question: "Stopped", answer_kind: "resume" } },
  { ...base, id: "asks", run_active: false, next_step: "stop", question: { question: "Which?", answer_kind: "decision" } },
  { ...base, id: "delivered", run_active: false, delivery: { status: "delivered" } },
  { ...base, id: "unknown" },
];
const reader = { read: () => ({ status: { schema_version: 1, changes }, error: null }) } as unknown as SwStatusReader;
const cards = changes.map((c) => ({ taskId: `sw:p1:${c.id}` }) as SwTaskCard);

const folder = mkdtempSync(path.join(os.tmpdir(), "sw-card-actions-"));
writeFileSync(path.join(folder, "sw.py"), "");
const sw = { id: "p1", path: folder, settings: { shipwrightVersion: "2.0" as const } };
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const offered = (deps: Parameters<typeof withSwCardActions>[3] = {}) =>
  Object.fromEntries(
    withSwCardActions([sw], cards, reader, { dataDir: folder, stops: { read: () => null }, ...deps }).map((c) => [
      c.taskId.split(":")[2],
      [c.swResume ? "resume" : "", c.swStop ? "stop" : ""].filter(Boolean).join(" "),
    ]),
  );

describe("actions of a 2.0 board card", () => {
  // @covers FR-01.01
  it("offers what the change's state allows", () => {
    expect(offered()).toEqual({ running: "stop", idle: "resume", resumable: "resume", asks: "", delivered: "", unknown: "" });
  });

  // @covers FR-01.01
  it("offers no second stop while one is requested, and no Resume while the change is written to", () => {
    const result = offered({ stops: { read: () => "asked" }, busy: new Set([`${folder}\0idle`]) });
    expect(result.running).toBe("");
    expect(result.idle).toBe("");
  });

  // @covers FR-01.01
  it("leaves the cards of a 1.0 project as they are", () => {
    expect(withSwCardActions([{ ...sw, settings: {} }], cards, reader)).toEqual(cards);
  });
});
