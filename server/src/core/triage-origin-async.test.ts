/*
 * triage-origin-async.test.ts — real-git coverage for the non-blocking
 * delivered-origin load. iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * Uses a real bare origin + clone so the single-process `rev-parse @{u}
 * --symbolic-full-name @{u}` trick, the SHA-keyed snapshot cache and the
 * `rev-list` behind count are exercised against actual git, not a mock.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Fetch scheduling is covered in triage-origin.test.ts. This file tests real
// foreground git reads against a fixed snapshot; no detached child may race cleanup.
vi.mock(import("./triage-origin.js"), async (original) => ({
  ...await original(),
  scheduleFetch: vi.fn(),
}));

import {
  _resetOriginAsyncState_TEST_ONLY,
  loadDeliveredOriginAsync,
} from "./triage-origin-async.js";

function git(cwd: string, args: string[]): string {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf-8", shell: false });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`git ${args[0]} exited ${r.status}: ${r.stderr}`);
  return r.stdout;
}

const APPEND =
  '{"event":"append","id":"trg-orig0001","ts":"2026-06-01T08:00:00Z","originalTs":"2026-06-01T08:00:00Z","source":"drift","severity":"high","kind":"bug","title":"t","detail":"d","evidencePath":null,"runId":null,"commit":null,"dedupKey":"drift:1","status":"triage","suggestedPriority":"P1","suggestedDomain":"engineering"}';

describe("loadDeliveredOriginAsync", () => {
  let root: string;
  let clone: string;

  // Tests only read the Git snapshot; reset the in-memory caches per case.
  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "origin-async-"));
    const bare = path.join(root, "origin.git");
    clone = path.join(root, "clone");
    git(root, ["init", "--bare", "-b", "main", bare]);
    git(root, ["clone", bare, clone]);
    git(clone, ["config", "user.email", "t@t.t"]);
    git(clone, ["config", "user.name", "t"]);
    mkdirSync(path.join(clone, ".shipwright"), { recursive: true });
    writeFileSync(
      path.join(clone, ".shipwright", "triage.jsonl"),
      `{"v":1,"schema":"triage","created":"2026-06-01T00:00:00Z"}\n${APPEND}\n`,
    );
    git(clone, ["add", "."]);
    git(clone, ["commit", "-m", "init"]);
    git(clone, ["branch", "-M", "main"]);
    git(clone, ["push", "-u", "origin", "main"]);
  });
  beforeEach(_resetOriginAsyncState_TEST_ONLY);
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  // @covers FR-01.30
  it("resolves the upstream snapshot and a zero behind-count", async () => {
    const r = await loadDeliveredOriginAsync(clone, { enabled: true });
    expect(r.originAvailable).toBe(true);
    expect(r.localBehind).toBe(0);
    expect(r.originRawLines?.some((l) => l.id === "trg-orig0001")).toBe(true);
  });

  // @covers FR-01.30
  it("degrades to local-only when disabled or when there is no upstream", async () => {
    expect((await loadDeliveredOriginAsync(clone, { enabled: false })).originAvailable).toBe(false);
    const lone = path.join(root, "lone");
    git(root, ["init", lone]);
    const r = await loadDeliveredOriginAsync(lone, { enabled: true });
    expect(r).toEqual({ originRawLines: null, originAvailable: false, localBehind: null });
  });

  // @covers FR-01.30
  it("concurrent reads share one probe (singleflight) and a repeat read is memoized", async () => {
    const [a, b, c] = await Promise.all([
      loadDeliveredOriginAsync(clone, { enabled: true }),
      loadDeliveredOriginAsync(clone, { enabled: true }),
      loadDeliveredOriginAsync(clone, { enabled: true }),
    ]);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(await loadDeliveredOriginAsync(clone, { enabled: true })).toBe(a);
  });

  // @covers FR-01.30
  it("never blocks the event loop while git runs (timers keep firing)", async () => {
    let ticks = 0;
    const timer = setInterval(() => (ticks += 1), 1);
    try {
      expect((await loadDeliveredOriginAsync(clone, { enabled: true })).originAvailable).toBe(true);
      // spawnSync would freeze the loop for the whole probe → 0 ticks.
      expect(ticks).toBeGreaterThan(0);
    } finally {
      clearInterval(timer);
    }
  });
});
