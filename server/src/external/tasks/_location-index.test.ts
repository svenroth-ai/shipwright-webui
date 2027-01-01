import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { JsonlLocation } from "../../core/session-watcher.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { EXPECTING_FILE_MS, SessionLocationIndex, MISSING_WALK_EVERY_MS, NEW_SESSION_TOLERANCE, WALK_EVERY_MS } from "./_location-index.js";

const flush = () => new Promise((r) => setTimeout(r, 0));
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function harness() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "loc-"));
  dirs.push(dir);
  const files = new Map<string, JsonlLocation>();
  const state = { walks: 0, now: Date.now() };
  const index = new SessionLocationIndex(
    {
      findManyByUuid: async (set) => {
        state.walks++;
        return new Map([...set].filter((u) => files.has(u)).map((u) => [u, files.get(u)!]));
      },
    },
    () => state.now,
  );
  const add = (uuid: string, ageMs = 3_600_000) => {
    const p = path.join(dir, `${uuid}.jsonl`);
    writeFileSync(p, "x\n");
    const at = new Date(Date.now() - ageMs);
    utimesSync(p, at, at);
    files.set(uuid, { path: p, encodedCwd: "c", mtimeMs: at.getTime(), sizeBytes: 2 });
    return p;
  };
  return { index, state, files, add };
}

describe("SessionLocationIndex", () => {
  it("walks once and then answers from memory", async () => {
    const { index, state, add } = harness();
    add("a");
    expect([...(await index.locate(["A"])).keys()]).toEqual(["a"]);
    await index.locate(["a"]);
    expect(state.walks).toBe(1);
  });

  it("a hot session's mtime is live, and a vanished file is dropped", async () => {
    const { index, add } = harness();
    const p = add("a");
    await index.locate(["a"], ["a"]);
    const later = new Date(Date.now() - 1000);
    utimesSync(p, later, later);
    expect((await index.locate(["a"], ["a"])).get("a")!.mtimeMs).toBeCloseTo(later.getTime(), -1);
    rmSync(p);
    expect((await index.locate(["a"], ["a"])).size).toBe(0);
  });

  it("refreshes cold sessions in the background after the interval", async () => {
    const { index, state, files, add } = harness();
    add("a");
    await index.locate(["a"]);
    files.delete("a");
    state.now += WALK_EVERY_MS;
    expect((await index.locate(["a"])).size).toBe(1);
    await flush();
    expect((await index.locate(["a"])).size).toBe(0);
  });

  it("finds a new open session's file on a later poll, sooner than the normal interval", async () => {
    const { index, state, add } = harness();
    await index.locate(["a"], ["a"]);
    add("a");
    state.now += MISSING_WALK_EVERY_MS;
    expect((await index.locate(["a"], ["a"])).size).toBe(0);
    await flush();
    expect((await index.locate(["a"], ["a"])).size).toBe(1);
  });

  it("waits for a walk when many sessions were never looked for", async () => {
    const { index, state, add } = harness();
    await index.locate(["a"]);
    const many = Array.from({ length: NEW_SESSION_TOLERANCE + 1 }, (_, i) => `n${i}`);
    many.forEach((u) => add(u));
    expect((await index.locate(many)).size).toBe(many.length);
    expect(state.walks).toBe(2);
  });
});

describe("SessionLocationIndex, late and unreadable files", () => {
  it("a live terminal's file is served on the very next call, long after the expecting window", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "live-"));
    dirs.push(root);
    let now = Date.now();
    const index = new SessionLocationIndex({ findManyByUuid: async () => new Map() }, () => now, root);
    const live = new Map([["a", "C:\\work\\my.app"]]);
    await index.locate(["a"], ["a"], live);
    now += EXPECTING_FILE_MS * 5;
    mkdirSync(path.join(root, "C--work-my-app"));
    writeFileSync(path.join(root, "C--work-my-app", "a.jsonl"), "x\n");
    expect((await index.locate(["a"], ["a"], live)).get("a")?.sizeBytes).toBe(2);
  });

  it("a live terminal keeps the short walk interval when the file is elsewhere", async () => {
    const { index, state, add } = harness();
    const live = new Map([["a", "/nowhere"]]);
    await index.locate(["a"], ["a"], live);
    state.now += EXPECTING_FILE_MS * 5;
    await index.locate(["a"], ["a"], live);
    await flush();
    add("a");
    state.now += MISSING_WALK_EVERY_MS;
    await index.locate(["a"], ["a"], live);
    await flush();
    expect((await index.locate(["a"], ["a"], live)).size).toBe(1);
  });

  it("keeps the last location when the walk could not read it, drops it when it is gone", async () => {
    let fail: string | null = null;
    let gone = false;
    const root = path.join("root", "projects");
    const sub = path.join(root, "c");
    const err = (code: string) => Object.assign(new Error(code), { code });
    const watcher = new SessionWatcher({
      projectsDir: root,
      readdir: async (p) => {
        if (fail === p) throw err("EBUSY");
        return p === root ? ["c"] : gone ? [] : ["a.jsonl"];
      },
      stat: async () => ({ mtimeMs: 1, size: 2, isDirectory: () => true }),
    });
    let now = Date.now();
    const index = new SessionLocationIndex(watcher, () => now);
    const again = async () => {
      now += WALK_EVERY_MS;
      await index.locate(["a"]);
      await flush();
      return (await index.locate(["a"])).size;
    };
    expect((await index.locate(["a"])).size).toBe(1);
    fail = sub;
    expect(await again()).toBe(1);
    fail = root;
    expect(await again()).toBe(1);
    fail = null;
    gone = true;
    expect(await again()).toBe(0);
  });
});

// @covers FR-01.01
describe("what an earlier server found", () => {
  it("answers the first call without waiting for the walk, and takes only session files", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "loc-kept-"));
    const projects = path.join(dir, "projects");
    const file = path.join(dir, "kept.json");
    const loc = (u: string, p: string) => [u, { path: p, encodedCwd: "c", mtimeMs: 1, sizeBytes: 1 }];
    writeFileSync(file, JSON.stringify({ covered: ["a", "b", "draft"], found: [loc("a", path.join(projects, "c", "a.jsonl")), loc("b", path.join(dir, "secret.txt"))] }));
    const walk = vi.fn(() => new Promise<Map<string, never>>(() => {}));
    mkdirSync(path.join(projects, "c"), { recursive: true });
    writeFileSync(path.join(projects, "c", "a.jsonl"), "x");
    const index = new SessionLocationIndex({ findManyByUuid: walk }, () => 1_000_000_000, projects);
    index.keepIn(file);
    const found = await index.locate(["a", "b", "draft"]);
    expect([...found.keys()]).toEqual(["a"]);
    expect(walk).toHaveBeenCalledTimes(1);
    rmSync(dir, { recursive: true, force: true });
  });

  it("never reports a deleted transcript, and looks for a hot session nothing is kept about", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "loc-kept-"));
    dirs.push(dir);
    const file = path.join(dir, "kept.json");
    const gone = { path: path.join(dir, "c", "a.jsonl"), encodedCwd: "c", mtimeMs: 1, sizeBytes: 1 };
    writeFileSync(file, JSON.stringify({ covered: ["a"], found: [["a", gone]] }));
    mkdirSync(path.join(dir, "C--work-app"));
    writeFileSync(path.join(dir, "C--work-app", "b.jsonl"), "x\n");
    const index = new SessionLocationIndex({ findManyByUuid: () => new Promise(() => {}) }, Date.now, dir);
    index.keepIn(file);
    const found = await index.locate(["a", "b"], ["b"], new Map(), new Map([["b", "C:\\work\\app"]]));
    expect([...found.keys()]).toEqual(["b"]);
  });

  it("is saved by one server and read by the next, pruned to the stored tasks", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "loc-kept-"));
    dirs.push(dir);
    const file = path.join(dir, "kept.json");
    mkdirSync(path.join(dir, "c"));
    const found = (u: string): [string, JsonlLocation] => {
      const p = path.join(dir, "c", `${u}.jsonl`);
      writeFileSync(p, "x\n");
      return [u, { path: p, encodedCwd: "c", mtimeMs: 1, sizeBytes: 2 }];
    };
    const first = new SessionLocationIndex({ findManyByUuid: async () => new Map([found("a"), found("deleted-task")]) }, Date.now, dir);
    first.keepIn(file, () => ["A"]);
    await first.locate(["a", "deleted-task"]);
    await vi.waitFor(() => expect(JSON.parse(readFileSync(file, "utf-8")).covered).toEqual(["a"]));
    const next = new SessionLocationIndex({ findManyByUuid: () => new Promise(() => {}) }, Date.now, dir);
    next.keepIn(file);
    expect([...(await next.locate(["a"])).keys()]).toEqual(["a"]);
  });

  it("ignores a corrupt file", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "loc-kept-"));
    dirs.push(dir);
    const file = path.join(dir, "kept.json");
    writeFileSync(file, "{not json");
    const walk = vi.fn(async () => new Map<string, never>());
    const index = new SessionLocationIndex({ findManyByUuid: walk }, Date.now, dir);
    index.keepIn(file);
    expect((await index.locate(["a"])).size).toBe(0);
    expect(walk).toHaveBeenCalled();
  });
});
