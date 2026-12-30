import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSwFindingLinks } from "./sw-finding-links.js";
import type { SwSnapshot } from "./sw-status-reader.js";
import { readFixNowTriageId } from "./task-triage-link.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sw-links-"));
  writeFileSync(path.join(dir, "sw.py"), "");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const snapshot = (findings: unknown[], error: string | null = null): SwSnapshot => ({
  status: { schema_version: 1, changes: [], open_findings: findings },
  error,
});
const links = () => createSwFindingLinks(path.join(dir, "data", "links.json"));

describe("which change took up which finding", () => {
  // @covers FR-01.01
  it("is kept, and names the finding on the change's card only", () => {
    links().link("p", "F-1", "fix-it");
    const project = { id: "p", path: dir, settings: { shipwrightVersion: "2.0" as const } };
    const cards = [{ taskId: "sw:p:fix-it" }, { taskId: "sw:p:other" }] as never[];
    const out = links().decorate([project], cards, { read: () => snapshot([{ id: "F-1" }]) });
    expect(out).toEqual([{ taskId: "sw:p:fix-it", fixNowForTriageId: "F-1" }, { taskId: "sw:p:other" }]);
  });

  // @covers FR-01.01
  it("goes once the finding is closed or the project leaves 2.0, never on a doubtful read", () => {
    const store = links();
    store.link("p", "F-1", "one");
    store.link("p", "F-2", "two");
    store.reconcile("p", true, snapshot([], "boom"));
    store.reconcile("p", true, { status: null, error: null });
    store.reconcile("p", true, snapshot([{ id: "F-2" }, { file: "x.json" }]));
    expect(Object.keys(store.of("p"))).toEqual(["F-1", "F-2"]);
    store.reconcile("p", true, snapshot([{ id: "F-2" }]));
    expect(store.of("p")).toEqual({ "F-2": "two" });
    store.reconcile("p", false);
    expect(store.of("p")).toEqual({});
  });

  // @covers FR-01.01
  it("is kept by a saved draft too", () => {
    expect(readFixNowTriageId({ fixNowForTriageId: "0123456789abcdef0123" })).toEqual({ fixNowForTriageId: "0123456789abcdef0123" });
    expect(readFixNowTriageId({ fixNowForTriageId: "F 1" })).toEqual({});
  });
});
