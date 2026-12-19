/*
 * operator-route-guard.rotation.test.ts — the operator-route audit stays
 * bounded although refused calls are audited too (assistant-sessions WU 4A1,
 * carried over from WU B2's doubt review). Writes only to a temp folder.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OPERATOR_ROUTE_AUDIT_FILE, fileOperatorRouteAudit, sharedOperatorRouteAudit, type OperatorRouteAuditEntry } from "./operator-route-guard.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "wu4a1-audit-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const entry = (n: number): OperatorRouteAuditEntry => ({
  at: `2026-12-01T00:00:${String(n % 60).padStart(2, "0")}.000Z`,
  method: "POST",
  path: "/api/external/tasks/x/start-in-terminal",
  outcome: "refused",
  reason: "sec_fetch_site_not_same_origin",
  origin: null,
  secFetchSite: null,
  userAgent: "x".repeat(200),
} as OperatorRouteAuditEntry);

describe("operator-route audit rotation", () => {
  // @covers FR-01.71
  it("rotates to <file>.1 at the size cap, so at most two bounded files exist", () => {
    const max = 2_000;
    const sink = fileOperatorRouteAudit(dir, max);
    for (let i = 0; i < 100; i++) sink(entry(i));
    const file = path.join(dir, OPERATOR_ROUTE_AUDIT_FILE);
    expect(existsSync(`${file}.1`)).toBe(true);
    expect(existsSync(`${file}.2`)).toBe(false);
    const lineMax = JSON.stringify(entry(0)).length + 1;
    expect(statSync(file).size).toBeLessThan(max + lineMax);
    expect(statSync(`${file}.1`).size).toBeLessThan(max + lineMax);
    // The newest entry is in the live file, every line is whole JSON.
    const lines = readFileSync(file, "utf8").trim().split("\n");
    expect(JSON.parse(lines[lines.length - 1]).at).toBe(entry(99).at);
  });

  // @covers FR-01.71
  it("a new sink moves the previous run's file to .1 and starts counting from an empty live file", () => {
    const file = path.join(dir, OPERATOR_ROUTE_AUDIT_FILE);
    writeFileSync(file, "x".repeat(10_000)); // a previous run's large file
    const sink = fileOperatorRouteAudit(dir, 2_000);
    sink(entry(1));
    expect(statSync(`${file}.1`).size).toBe(10_000);
    expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(1);
  });

  // @covers FR-01.71
  it("a failed rotation throws (the guard answers 503) and is tried again on the next call", () => {
    const file = path.join(dir, OPERATOR_ROUTE_AUDIT_FILE);
    writeFileSync(file, "old\n");
    mkdirSync(path.join(`${file}.1`, "occupied"), { recursive: true }); // a rename onto a non-empty folder fails
    const sink = fileOperatorRouteAudit(dir, 2_000);
    expect(() => sink(entry(1))).toThrow();
    expect(readFileSync(file, "utf8")).toBe("old\n"); // nothing written past the failed rotation
    rmSync(`${file}.1`, { recursive: true, force: true });
    sink(entry(2));
    expect(readFileSync(`${file}.1`, "utf8")).toBe("old\n");
    expect(JSON.parse(readFileSync(file, "utf8").trim()).at).toBe(entry(2).at);
  });

  // @covers FR-01.71
  it("below the cap nothing rotates", () => {
    const sink = fileOperatorRouteAudit(dir);
    sink(entry(1));
    expect(existsSync(path.join(dir, `${OPERATOR_ROUTE_AUDIT_FILE}.1`))).toBe(false);
  });
});

// @covers FR-01.86
describe("sharedOperatorRouteAudit: one sink per data dir", () => {
  it("two wirings that ask for the same folder write into one live file, and nothing moves to .1", () => {
    const first = sharedOperatorRouteAudit(dir);
    const second = sharedOperatorRouteAudit(path.join(dir, "."));
    expect(second).toBe(first);
    first(entry(1));
    second(entry(2));
    expect(existsSync(path.join(dir, `${OPERATOR_ROUTE_AUDIT_FILE}.1`))).toBe(false);
    expect(readFileSync(path.join(dir, OPERATOR_ROUTE_AUDIT_FILE), "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("another folder gets its own sink", () => {
    expect(sharedOperatorRouteAudit(path.join(dir, "other"))).not.toBe(sharedOperatorRouteAudit(dir));
  });
});
