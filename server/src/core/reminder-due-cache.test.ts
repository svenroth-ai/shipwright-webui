import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createReminderDueKept } from "./reminder-due-kept.js";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReminderDueResult } from "./reminder-cli-runner.js";
import { createReminderDueCache, reminderSourceStamp, MAX_AGE_MS, MIN_REFRESH_GAP_MS } from "./reminder-due-cache.js";

const ok = (title: string, storeKey: string | null = "s1"): ReminderDueResult => ({
  kind: "ok",
  storeKey,
  view: { contractVersion: 1, on: title, reminderCorruptLines: 0, triageError: null, items: [] },
});
const on = (r: ReminderDueResult) => (r.kind === "ok" ? r.view.on : r.kind);
const flush = () => new Promise((r) => setTimeout(r, 0));

function harness(storeKey = (_p: string) => "s1") {
  const state = { now: Date.parse("2026-12-30T10:00:00Z"), stamp: "a", calls: 0, fail: false, gate: null as Promise<void> | null };
  const cache = createReminderDueCache({
    read: async (p) => {
      const n = ++state.calls;
      if (state.gate) await state.gate;
      return state.fail ? { kind: "failed", reason: "x" } : ok(`${p}#${n}`, storeKey(p));
    },
    sourceStamp: async () => state.stamp,
    storeStamp: async () => "",
    now: () => state.now,
  });
  return { state, cache };
}

describe("reminder due cache", () => {
  it("serves the last result without running the CLI again, one run for concurrent callers", async () => {
    const { state, cache } = harness();
    const [a, b] = await Promise.all([cache.read("p"), cache.read("p")]);
    expect([on(a), on(b)]).toEqual(["p#1", "p#1"]);
    expect(on(await cache.read("p"))).toBe("p#1");
    expect(state.calls).toBe(1);
  });

  it("keeps projects apart", async () => {
    const { cache } = harness();
    expect(on(await cache.read("p"))).toBe("p#1");
    expect(on(await cache.read("q"))).toBe("q#2");
    expect(on(await cache.read("p"))).toBe("p#1");
  });

  it("an old or changed store is refreshed in the background", async () => {
    const { state, cache } = harness();
    await cache.read("p");
    state.now += MAX_AGE_MS;
    expect(on(await cache.read("p"))).toBe("p#1");
    await flush();
    expect(on(await cache.read("p"))).toBe("p#2");
    state.stamp = "b";
    state.now += MIN_REFRESH_GAP_MS;
    expect(on(await cache.read("p"))).toBe("p#2");
    await flush();
    expect(on(await cache.read("p"))).toBe("p#3");
  });

  it("sweep refreshes only what changed on disk", async () => {
    const { state, cache } = harness();
    await cache.read("p");
    state.now += MIN_REFRESH_GAP_MS;
    await cache.sweep();
    expect(state.calls).toBe(1);
    state.stamp = "b";
    await cache.sweep();
    await flush();
    expect(state.calls).toBe(2);
  });

  it("a new day is never answered from yesterday", async () => {
    const { state, cache } = harness();
    await cache.read("p");
    state.now += 24 * 3_600_000;
    expect(on(await cache.read("p"))).toBe("p#2");
  });

  it("a write drops the project and every project on the same store, not others", async () => {
    const { cache } = harness((p) => (p === "other" ? "s2" : "s1"));
    await cache.read("p");
    await cache.read("nested");
    await cache.read("other");
    cache.invalidate("p");
    expect(on(await cache.read("p"))).toBe("p#4");
    expect(on(await cache.read("nested"))).toBe("nested#5");
    expect(on(await cache.read("other"))).toBe("other#3");
  });

  it("a read that started before a write is neither joined nor stored", async () => {
    const { state, cache } = harness();
    let open!: () => void;
    state.gate = new Promise<void>((r) => (open = r));
    const before = cache.read("p");
    await flush();
    cache.invalidate("p");
    state.gate = null;
    expect(on(await cache.read("p"))).toBe("p#2");
    open();
    await before;
    expect(on(await cache.read("p"))).toBe("p#2");
  });

  it("a failure is served at once as a failure and retried in the background", async () => {
    const { state, cache } = harness();
    state.fail = true;
    expect(on(await cache.read("p"))).toBe("failed");
    state.fail = false;
    expect(on(await cache.read("p"))).toBe("failed");
    expect(state.calls).toBe(1);
    state.now += MIN_REFRESH_GAP_MS;
    state.gate = new Promise<void>(() => {}); // the retry hangs; the reader must not
    expect(on(await cache.read("p"))).toBe("failed");
    expect(state.calls).toBe(2);
  });

  it("asked to check again, a kept failure is read before answering; a good answer stays kept", async () => {
    const { state, cache } = harness();
    state.fail = true;
    await cache.read("p");
    state.fail = false;
    expect(on(await cache.read("p"))).toBe("failed");
    expect(on(await cache.read("p", true))).toBe("p#2");
    expect(on(await cache.read("p", true))).toBe("p#2");
    expect(state.calls).toBe(2);
  });

  it("sweep retries a failure although nothing changed on disk", async () => {
    const { state, cache } = harness();
    state.fail = true;
    await cache.read("p");
    state.fail = false;
    state.now += MIN_REFRESH_GAP_MS;
    await cache.sweep();
    await flush();
    expect(on(await cache.read("p"))).toBe("p#2");
  });

  it.runIf(process.platform === "win32")("a write drops every project of one store, however its path was spelled", async () => {
    const { state, cache } = harness((p) => (p === "p" ? "C:\\Store\\reminders.jsonl" : "c:/store/reminders.jsonl"));
    await cache.read("p");
    await cache.read("q");
    cache.invalidate("p");
    await cache.read("q");
    expect(state.calls).toBe(3);
  });

  it("a background refresh that fails after a good answer is shown, and recovers", async () => {
    const { state, cache } = harness();
    await cache.read("p");
    state.fail = true;
    state.now += MAX_AGE_MS;
    expect(on(await cache.read("p"))).toBe("p#1");
    await flush();
    expect(on(await cache.read("p"))).toBe("failed");
    state.fail = false;
    state.now += MIN_REFRESH_GAP_MS;
    await cache.read("p");
    await flush();
    expect(on(await cache.read("p"))).toBe("p#3");
  });

  it("an outside change during the first read is not lost", async () => {
    const { state, cache } = harness();
    let open!: () => void;
    state.gate = new Promise<void>((r) => (open = r));
    const first = cache.read("p");
    await flush();
    state.stamp = "b"; // changed after the stamp, while the CLI runs
    open();
    await first;
    state.gate = null;
    state.now += MIN_REFRESH_GAP_MS;
    await cache.sweep();
    await flush();
    expect(state.calls).toBe(2);
  });
});

describe("reminderSourceStamp", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it("changes when a store, the outbox or a worktree's triage log changes", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "stamp-"));
    dirs.push(root);
    const seen = new Set([await reminderSourceStamp(root, null)]);
    for (const dir of [".shipwright", ".worktrees/w1/.shipwright"]) mkdirSync(path.join(root, dir), { recursive: true });
    for (const file of [".shipwright/reminders.jsonl", ".shipwright/triage.outbox.jsonl", ".worktrees/w1/.shipwright/triage.jsonl"]) {
      writeFileSync(path.join(root, file), "{}\n");
      seen.add(await reminderSourceStamp(root, null));
    }
    expect(seen.size).toBe(4);
  });
});

// @covers FR-01.01
describe("the answers of an earlier server", () => {
  const view = { contractVersion: 1 as const, on: "2026-11-22", reminderCorruptLines: 0, triageError: null };
  const ok = { kind: "ok" as const, view: { ...view, items: [] }, storeKey: null };
  const today = new Date().toISOString().slice(0, 10);
  let dir: string;
  let file: string;
  const setUp = () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "due-kept-"));
    file = path.join(dir, "kept.json");
  };
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const cacheOver = (read: () => Promise<ReminderDueResult>) =>
    createReminderDueCache({ read, kept: createReminderDueKept(file), sourceStamp: async () => "" });

  it("are served marked while the CLI is asked, and a write drops only that project's", async () => {
    setUp();
    const first = createReminderDueKept(file);
    await Promise.all([first.save("/p", ok, today), first.save("/q", ok, today)]);
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const read = vi.fn(async () => (await gate, ok));
    const cache = cacheOver(read);
    expect(await cache.read("/p")).toEqual({ ...ok, lastKnown: true });
    expect(read).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(async () => expect(await cache.read("/p")).toEqual(ok));
    cache.invalidate("/p");
    expect(createReminderDueKept(file).load("/p", today)).toBeNull();
    await vi.waitFor(() => expect(createReminderDueKept(file).load("/q", today)).toEqual(ok));
    expect(createReminderDueKept(file).load("/p", today)).toBeNull();
  });

  it("are not served from another day, from another contract, or from a corrupt file", async () => {
    setUp();
    await createReminderDueKept(file).save("/p", ok, "2000-01-01");
    expect(await cacheOver(async () => ok).read("/p")).toEqual(ok);
    writeFileSync(file, JSON.stringify([["/p", today, { ...view, items: [], contractVersion: 2 }]]));
    expect(createReminderDueKept(file).load("/p", today)).toBeNull();
    writeFileSync(file, "[[");
    expect(createReminderDueKept(file).load("/p", today)).toBeNull();
  });

  it("survive overlapping saves, keeping registered projects only", async () => {
    setUp();
    const kept = createReminderDueKept(file, () => ["/p1", "/p2", "/p3"]);
    await Promise.all(["/p1", "/p2", "/p3", "/unregistered"].map((p) => kept.save(p, ok, today)));
    const back = createReminderDueKept(file);
    for (const p of ["/p1", "/p2", "/p3"]) expect(back.load(p, today)).toEqual(ok);
    expect(back.load("/unregistered", today)).toBeNull();
    expect(readdirSync(dir)).toEqual(["kept.json"]);
  });

  it("are not brought back by a save that was under way at the write", async () => {
    setUp();
    const kept = createReminderDueKept(file);
    const saved = kept.save("/p", ok, today);
    kept.clear(() => true);
    await saved;
    await vi.waitFor(() => expect(readFileSync(file, "utf-8")).toBe("[]"));
  });

  it("never turn a write into an error when the file cannot be removed", () => {
    setUp();
    mkdirSync(file);
    expect(() => createReminderDueKept(file).clear(() => true)).not.toThrow();
  });
});
