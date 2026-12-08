/*
 * `fixRef` overlay — mirrors Python `read_all_items` (shipwright PR 1249): a
 * card closed as fixed is `dismissed` plus the reference of the fixing change.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { defaultRun, resolvePython } from "./readiness-probe.js";
import { resolveTriageCliScript } from "./triage-cli-runner.js";
import { _clearCache_TEST_ONLY, readAllItems } from "./triage-store.js";

const ID = "trg-f1f1f1f1";
// Needs an installed plugin cache that knows `resolve` (CI has none, an older
// one lacks it); the parity fixtures cover the reader without it.
const cli = resolveTriageCliScript();
const canResolve = cli !== null && existsSync(path.join(path.dirname(cli), "..", "lib", "triage_resolve.py"));
const resolveIt = canResolve ? it : it.skip;

const append = JSON.stringify({
  event: "append", id: ID, ts: "2026-12-01T08:00:00Z", originalTs: "2026-12-01T08:00:00Z",
  source: "drift", severity: "high", kind: "bug", title: "T", detail: "D", status: "triage",
});

function status(minute: number, newStatus: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event: "status", id: ID, ts: `2026-12-01T09:0${minute}:00Z`,
    newStatus, by: "cli", reason: null, promotedTaskId: null, ...extra,
  });
}

describe("triage-store: fixRef", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    _clearCache_TEST_ONLY();
    dir = mkdtempSync(path.join(tmpdir(), "triage-fixref-"));
    file = path.join(dir, "triage.jsonl");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function fixRefAfter(...lines: string[]): unknown {
    writeFileSync(file, `${[append, ...lines].join("\n")}\n`);
    _clearCache_TEST_ONLY();
    return readAllItems(file)[0].fixRef;
  }

  const fixed = status(1, "dismissed", { fixRef: "PR #12" });

  // @covers FR-01.30
  it("is null on a card nobody closed as fixed, even if the append claims one", () => {
    expect(fixRefAfter()).toBeNull();
    writeFileSync(file, `${append.replace('"status":"triage"', '"status":"triage","fixRef":"x"')}\n`);
    _clearCache_TEST_ONLY();
    expect(readAllItems(file)[0].fixRef).toBeNull();
  });

  // @covers FR-01.30
  it("keeps the reference of a dismissal that names the fix", () => {
    expect(fixRefAfter(fixed)).toBe("PR #12");
  });

  // @covers FR-01.30
  it("clears the reference on any later status", () => {
    expect(fixRefAfter(fixed, status(2, "triage"))).toBeNull();
    expect(fixRefAfter(fixed, status(2, "snoozed"))).toBeNull();
    expect(fixRefAfter(fixed, status(2, "dismissed"))).toBeNull();
  });

  // @covers FR-01.30
  it("ignores a reference on a non-dismissal or of the wrong type", () => {
    expect(fixRefAfter(status(1, "snoozed", { fixRef: "PR #12" }))).toBeNull();
    expect(fixRefAfter(status(1, "dismissed", { fixRef: 12 }))).toBeNull();
  });

  // @covers FR-01.30
  it("is left alone by a status event with an unknown status", () => {
    expect(fixRefAfter(fixed, status(2, "archived"))).toBe("PR #12");
  });

  // @covers FR-01.30
  resolveIt("reads a card the real Python `resolve` closed exactly as Python does", async () => {
    const python = await resolvePython(defaultRun);
    const store = path.join(dir, ".shipwright", "triage.jsonl");
    mkdirSync(path.dirname(store));
    writeFileSync(store, `{"v":1,"schema":"triage","created":"2026-12-01T08:00:00Z"}\n${append}\n`);
    const run = (...args: string[]) =>
      execFileSync(python!.bin, [cli!, "--project-root", dir, ...args, "--json"], { encoding: "utf-8" });
    run("resolve", ID, "--fixed-by", "PR #12");
    const shown = JSON.parse(run("show", ID)).item;
    expect(shown.fixRef).toBe("PR #12");
    expect(readAllItems(store)[0]).toMatchObject(shown);
  }, 30_000); // real Python processes
});
