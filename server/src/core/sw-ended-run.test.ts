/*
 * A run of this server that ended without `sw` recording a stop: a reviewer that
 * could not run, or a run that broke down. Invented changes and logs only.
 */
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { swInboxEntries, swProjectQuestions } from "./sw-inbox.js";
import { swRunFolder } from "./sw-last-run.js";
import { swRememberFailure } from "./sw-late-failures.js";
import type { SwSnapshot } from "./sw-status-reader.js";

const RUN = "2027-01-02T10-22-40-724Z";
const ENDED = "2027-01-02T10:25:56.799Z";
/** As the core words it (tools/sw_reviewer.py). */
const REASON = "Reviewer unavailable: the invented reviewer is off. After resolution, continue with sw loop broke-off.";
const SAID = 'The step "Review cross" could not run.';
const report = (step: string, reason: string) => JSON.stringify({ step, reason });
/** What a loop prints when a review it announced cannot run. */
const UNAVAILABLE = [report("plan", "Write it"), report("review-cross", "announced"), report("review-cross", REASON)];

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sw-ended-"));
  writeFileSync(path.join(dir, "sw.py"), "");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function ran(id: string, lines: string[] = UNAVAILABLE, code = 3) {
  const folder = path.join(swRunFolder(dir, "sw", id), RUN);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "output.log"), `${lines.join("\n")}\n`);
  writeFileSync(path.join(folder, "exit.json"), JSON.stringify({ code, endedAt: ENDED }));
}
const change = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  intent: "x",
  next_step: "review-cross",
  run_active: false,
  delivery: { status: "not delivered" },
  ...over,
});
const resumeStop = (id: string, over: Record<string, unknown> = {}) =>
  change(id, { next_step: "stop", question: { question: "Stopped by hand", answer_kind: "resume" }, ...over });
const snapshot = (...changes: object[]): SwSnapshot => ({ error: null, status: { schema_version: 1, changes: changes as never } });
const inbox = (...changes: object[]) =>
  swInboxEntries(
    { getKnownProjectIds: () => ["sw"], getProjectById: () => ({ id: "sw", path: dir, settings: { shipwrightVersion: "2.0" } }), dataDir: dir },
    { read: () => snapshot(...changes) },
  );

describe("a 2.0 change whose run here ended without a recorded stop", () => {
  // @covers FR-01.04
  it("is listed with what could not run, in the WebUI's words, and Resume", () => {
    ran("broke-off");
    const rows = inbox(change("broke-off"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ refId: "broke-off", title: SAID, stop: "other", action: { type: "resume", question: SAID, run: RUN } });
    expect(rows[0].text).toBe(`**Stopped:** ${SAID}\n\nNo decision is needed. Resume starts a run.`);
    expect(JSON.stringify(rows)).not.toContain("sw loop");
  });

  // @covers FR-01.04
  it("is listed when the run broke down", () => {
    ran("broke-down", [report("stop", "The client did not start")], 1);
    expect(inbox(change("broke-down")).map((r) => r.title)).toEqual(['The run broke off at the step "Review cross" (exit code 1).']);
  });

  // @covers FR-01.04
  it.each([
    ["a run works on it", { run_active: true }],
    ["it is not known whether a run works", { run_active: null }],
    ["it is delivered", { delivery: { status: "delivered" } }],
    ["it moved on since the run ended", { last_activity: "2027-01-02T11:00:00Z" }],
    ["another step is next now", { next_step: "test" }],
  ])("is not listed when %s", (_why, over) => {
    ran("still");
    ran("control");
    expect(inbox(change("still", over), change("control")).map((r) => r.refId)).toEqual(["control"]);
  });

  // @covers FR-01.04
  it("is not listed for a step that was announced and never run, nor without a run here", () => {
    ran("handed-back", [report("plan", "Write it"), report("review-cross", "announced")]);
    ran("control");
    expect(inbox(change("handed-back"), change("never-run"), change("control")).map((r) => r.refId)).toEqual(["control"]);
  });

  // @covers FR-01.04
  it("leaves the entries the chat of a change shows as they are", () => {
    ran("broke-off");
    expect(inbox(change("broke-off"))).toHaveLength(1);
    expect(swProjectQuestions("sw", snapshot(change("broke-off")))).toEqual([]);
  });
});

describe("a Resume that failed afterwards", () => {
  // @covers FR-01.04
  it("has one row, in the WebUI's words, which resumes", () => {
    ran("broke-down", [report("stop", "The client did not start")], 1);
    swRememberFailure(swRunFolder(dir, "sw", "broke-down"), "Its run stopped at once.\nRun it again: python -m sw loop broke-down", Date.now() + 60_000);
    const rows = inbox(change("broke-down"));
    const said = 'The run broke off at the step "Review cross" (exit code 1).';
    expect(rows).toMatchObject([
      { refId: "broke-down", notice: "error", title: said, text: `${said}\n\nNo decision is needed. Resume starts a run.`, action: { type: "resume", run: RUN } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("sw loop");
  });
});

describe("a recorded stop that only needs resuming", () => {
  // @covers FR-01.04
  it("is listed once no run works on it, and not while one does", () => {
    expect(inbox(resumeStop("held", { run_active: true }))).toEqual([]);
    expect(inbox(resumeStop("held")).map((r) => [r.refId, r.action?.type])).toEqual([["held", "resume"]]);
  });
});

describe("a run that died without an exit record", () => {
  // @covers FR-01.04
  it("is listed as ended without a result", () => {
    const folder = path.join(swRunFolder(dir, "sw", "died"), "2026-01-01T00-00-00-000Z");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "output.log"), "");
    utimesSync(path.join(folder, "output.log"), new Date("2026-01-01"), new Date("2026-01-01"));
    expect(inbox(change("died")).map((r) => r.title)).toEqual(['The run ended without a result at the step "Review cross".']);
  });
});
