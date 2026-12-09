/*
 * Reader tolerance that must match Python `read_all_items` (shared triage
 * tool): a malformed ITEM stays visible, a damaged EVENT is skipped whole, and
 * valid records behind a damaged prefix are recovered. The fixtures prove the
 * same against the real tool; these pin each rule on its own.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { splitRecords } from "./jsonl-records.js";
import { isTriageRecord } from "./triage-raw.js";
import { _clearCache_TEST_ONLY, readAllItems } from "./triage-store.js";

const rec = (id: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    event: "append", id, ts: "2026-12-01T08:00:00Z", originalTs: "2026-12-01T08:00:00Z",
    source: "drift", severity: "high", kind: "bug", title: "T", detail: "D", status: "triage",
    ...extra,
  });

const flip = (id: string, minute: number, extra: Record<string, unknown>): string =>
  JSON.stringify({
    event: "status", id, ts: `2026-12-01T09:0${minute}:00Z`, by: "cli", reason: "r",
    promotedTaskId: null, ...extra,
  });

// @covers FR-01.30
describe("triage reader tolerance (parity with the shared tool)", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    _clearCache_TEST_ONLY();
    dir = mkdtempSync(path.join(tmpdir(), "triage-tolerance-"));
    file = path.join(dir, "triage.jsonl");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const read = (lines: string[]) => {
    writeFileSync(file, `${lines.join("\n")}\n`);
    return readAllItems(file);
  };

  it.each([["open"], [null], ["done"]])("an append with status %j reads as triage", (bad) => {
    const [item] = read([rec("trg-a1", { status: bad })]);
    expect(item.status).toBe("triage");
  });

  it("an append without a status reads as triage", () => {
    const raw = JSON.parse(rec("trg-a2")) as Record<string, unknown>;
    delete raw.status;
    const [item] = read([JSON.stringify(raw)]);
    expect(item.status).toBe("triage");
  });

  it("a status event with an unknown status is skipped whole", () => {
    const [item] = read([
      rec("trg-b1"),
      flip("trg-b1", 1, { newStatus: "snoozed", revisitAt: "2099-01-01" }),
      flip("trg-b1", 2, { newStatus: "bogus", by: "someone-else", reason: "x", revisitAt: null }),
    ]);
    expect(item.status).toBe("snoozed");
    expect(item.revisitAt).toBe("2099-01-01");
    expect(item.statusBy).toBe("cli");
    expect(item.statusReason).toBe("r");
  });

  it("recovers the valid records behind a damaged prefix", () => {
    const items = read([`42${rec("trg-c1")}`, `${rec("trg-c2")}  ${rec("trg-c3")}`]);
    expect(items.map((i) => i.id).sort()).toEqual(["trg-c1", "trg-c2", "trg-c3"]);
  });

  it("does not turn an object nested in the wreckage into a record", () => {
    const forged = '{"meta":{"event":"append","id":"trg-forged"}';
    const items = read([`${forged}${rec("trg-d1")}`]);
    expect(items.map((i) => i.id)).toEqual(["trg-d1"]);
  });

  it("splitRecords fails closed without a record predicate", () => {
    const line = `42${rec("trg-e1")}`;
    expect(splitRecords(line).records).toEqual([]);
    expect(splitRecords(line, isTriageRecord).records).toHaveLength(1);
  });

  it("isTriageRecord needs every key the writer always emits", () => {
    expect(isTriageRecord(JSON.parse(rec("trg-f1")))).toBe(true);
    expect(isTriageRecord({ event: "append", id: "trg-f2" })).toBe(false);
    expect(isTriageRecord({ event: "amend", id: "x", ts: "t", by: "b" })).toBe(false);
    expect(isTriageRecord({ event: "amend", id: "x", ts: "t", by: "b", title: "n" })).toBe(true);
    expect(isTriageRecord({ event: "toString", id: "x" })).toBe(false);
    expect(isTriageRecord({ v: 1 })).toBe(false);
  });
});
