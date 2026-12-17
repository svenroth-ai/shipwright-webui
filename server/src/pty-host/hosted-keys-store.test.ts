import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HostedKeysStore } from "./hosted-keys-store.js";

const dirs: string[] = [];
const tmp = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "hk-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

// @covers FR-01.28
describe("HostedKeysStore", () => {
  it("reports a missing and an unreadable file instead of pretending nothing is hosted", () => {
    const d = tmp();
    const s = new HostedKeysStore(d);
    expect(s.read()).toEqual({ state: "missing" });
    fs.writeFileSync(path.join(d, "hosted-keys.json"), "{not json");
    expect(s.read()).toEqual({ state: "corrupt" });
    fs.writeFileSync(path.join(d, "hosted-keys.json"), JSON.stringify({ v: 2, keys: [] }));
    expect(s.read()).toEqual({ state: "corrupt" });
  });

  it("writes a key to disk at reserve time (write-ahead) and removes it on release", () => {
    const d = tmp();
    const s = new HostedKeysStore(d);
    s.reserve("task-1");
    s.reserve("task-2");
    expect(new HostedKeysStore(d).read()).toEqual({ state: "ok", keys: new Set(["task-1", "task-2"]) });
    s.release("task-1");
    expect(new HostedKeysStore(d).read()).toEqual({ state: "ok", keys: new Set(["task-2"]) });
    expect(fs.readdirSync(d).filter((f) => f.includes(".tmp-"))).toEqual([]);
  });

  it("loads what a previous server saved; replaceAll seeds the file (first upgrade)", () => {
    const d = tmp();
    new HostedKeysStore(d).reserve("old");
    const s = new HostedKeysStore(d);
    expect(s.load()).toEqual({ state: "ok", keys: new Set(["old"]) });
    s.replaceAll(["a", "b", ""]);
    expect(new HostedKeysStore(d).read()).toEqual({ state: "ok", keys: new Set(["a", "b"]) });
  });

  it("never drops a write that could not take the lock: it is retried", async () => {
    const d = tmp();
    const s = new HostedKeysStore(d);
    fs.mkdirSync(path.join(d, "hosted-keys.lock")); // a fresh lock held by someone else
    s.reserve("late");
    expect(new HostedKeysStore(d).read().state).toBe("missing");
    fs.rmdirSync(path.join(d, "hosted-keys.lock"));
    await new Promise((r) => setTimeout(r, 900));
    expect(new HostedKeysStore(d).read()).toEqual({ state: "ok", keys: new Set(["late"]) });
  });
});
