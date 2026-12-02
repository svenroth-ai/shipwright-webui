/*
 * leadwright-state-watched-by.test.ts — the `watchedBy` slice WU 11's answer
 * route reads through B1's reader: validated on its own against the vendored
 * schema; a broken one never blanks the assistants. Temp leadsRoots only.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readLeadwrightState, resetLeadwrightStateCache } from "./leadwright-state-reader.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../test/leadwright-state-fixture.js";

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "lw-watched-by-"));
  resetLeadwrightStateCache();
});
afterEach(() => rmSync(leadsRoot, { recursive: true, force: true }));

const withWatchedBy = (watchedBy: unknown) => ({ ...leadwrightStateDoc({ watcher: makeAssistant("watcher") }), watchedBy });

describe("readLeadwrightState — watchedBy", () => {
  // @covers FR-01.10
  it("returns the watch assignments as Leadwright writes them", () => {
    writeLeadwrightState(leadsRoot, withWatchedBy({ "task-1": { assistant: "watcher", setBy: "operator", at: "2026-12-02T09:00:00Z" } }));
    const r = readLeadwrightState(leadsRoot);
    expect(r.ok && r.state.watchedBy).toEqual({ "task-1": { assistant: "watcher", setBy: "operator", at: "2026-12-02T09:00:00Z" } });
  });

  // @covers FR-01.10
  it("a broken watch list is named on its own; the assistants still read", () => {
    writeLeadwrightState(leadsRoot, withWatchedBy({ "task-1": { assistant: "watcher", setBy: "daemon", at: "2026-12-02T09:00:00Z" } }));
    const r = readLeadwrightState(leadsRoot);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.watchedBy).toBeUndefined();
    expect(r.state.watchedByInvalid).toMatch(/^invalid at /);
    expect(Object.keys(r.state.assistants ?? {})).toEqual(["watcher"]);
  });

  // @covers FR-01.10
  it("a file without watchedBy has no watcher and no problem", () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ watcher: makeAssistant("watcher") }));
    const r = readLeadwrightState(leadsRoot);
    expect(r.ok && r.state.watchedBy).toBeUndefined();
    expect(r.ok && r.state.watchedByInvalid).toBeUndefined();
  });
});
