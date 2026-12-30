import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { JsonlLocation } from "../../core/session-watcher.js";
import { SessionLocationIndex, MISSING_WALK_EVERY_MS, NEW_SESSION_TOLERANCE, WALK_EVERY_MS } from "./_location-index.js";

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
