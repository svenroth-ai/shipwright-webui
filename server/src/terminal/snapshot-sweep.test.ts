/*
 * FR-01.28 - snapshot retention sweep, observed on DISK (listing of the directory after each pass).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { SnapshotStore } from "./snapshot-store.js";
import { sweepExpiredSnapshots } from "./snapshot-sweep.js";

const OTHER = "aaaaaaaa-bbbb-cccc-dddd-000000000002";
const DAY = 24 * 60 * 60 * 1000;
const listing = (dir: string): string[] => (fsSync.existsSync(dir) ? fsSync.readdirSync(dir).sort() : []);
const snapshotFiles = (dir: string): string[] => listing(dir).filter((n) => n.includes(".snapshot"));

let dir = "";
beforeEach(() => { dir = fsSync.mkdtempSync(path.join(os.tmpdir(), "snap-sweep-")); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

/** `historyOn` only decides whether the store was initialised, as index.ts does (history off: no directory is created). */
async function startServer(historyOn: boolean): Promise<{ snapshots: SnapshotStore }> {
  const snapshots = new SnapshotStore(dir);
  if (historyOn) await snapshots.init();
  return { snapshots };
}

// @covers FR-01.28
describe("snapshot retention sweep", () => {
  async function seed(id: string, ageDays: number): Promise<void> {
    const f = path.join(dir, `${id}.snapshot`);
    await fs.writeFile(f, "# shipwright-snapshot v2 xterm@6.0.0 80x24\nx");
    const t = new Date(Date.now() - ageDays * DAY);
    await fs.utimes(f, t, t);
  }
  const ids = {
    oldIdle: "bbbbbbbb-0000-0000-0000-000000000001",
    young: "bbbbbbbb-0000-0000-0000-000000000002",
    oldActive: "bbbbbbbb-0000-0000-0000-000000000003",
    oldRunning: "bbbbbbbb-0000-0000-0000-000000000004",
  };

  for (const historyOn of [true, false]) {
    it(`history ${historyOn ? "on" : "off"}: an old snapshot of an inactive task goes; a younger one, an active task's and a running terminal's stay`, async () => {
      for (const [id, age] of [[ids.oldIdle, 3], [ids.young, 0.5], [ids.oldActive, 3], [ids.oldRunning, 3]] as const) await seed(id, age);
      const rig = await startServer(historyOn);
      const running = new Set([ids.oldRunning]);
      const active = new Set([ids.oldActive]);
      const res = await sweepExpiredSnapshots(rig.snapshots, 1, { isActive: (id) => active.has(id) || running.has(id) });
      expect(res).toMatchObject({ deleted: 1, errors: 0 });
      expect(snapshotFiles(dir)).toEqual([ids.young, ids.oldActive, ids.oldRunning].map((i) => `${i}.snapshot`).sort());
    });
  }

  it("a task that became active after the listing is re-checked inside the queue and kept", async () => {
    await seed(ids.oldIdle, 3);
    const rig = await startServer(true);
    let calls = 0;
    const res = await sweepExpiredSnapshots(rig.snapshots, 1, { isActive: () => ++calls > 1 }); // inactive when listed, active when deleting
    expect(res.deleted).toBe(0);
    expect(snapshotFiles(dir)).toEqual([`${ids.oldIdle}.snapshot`]);
  });

  it("a snapshot refreshed after the listing is re-checked by age inside the queue and kept", async () => {
    await seed(ids.oldIdle, 3);
    const rig = await startServer(true);
    let calls = 0;
    const res = await sweepExpiredSnapshots(rig.snapshots, 1, {
      isActive: () => { if (++calls === 1) { const f = path.join(dir, `${ids.oldIdle}.snapshot`); fsSync.utimesSync(f, new Date(), new Date()); } return false; },
    });
    expect(res.deleted).toBe(0);
    expect(snapshotFiles(dir)).toEqual([`${ids.oldIdle}.snapshot`]);
  });

  it("an old snapshot whose output log is fresh (task just stopped, exit write skipped) is kept; with an old log it goes", async () => {
    await seed(ids.oldIdle, 3);
    await seed(ids.young, 3);
    await fs.writeFile(path.join(dir, `${ids.oldIdle}.log`), "recent output"); // fresh mtime
    const old = new Date(Date.now() - 3 * DAY);
    await fs.writeFile(path.join(dir, `${ids.young}.log`), "old output");
    await fs.utimes(path.join(dir, `${ids.young}.log`), old, old);
    const rig = await startServer(true);
    const res = await sweepExpiredSnapshots(rig.snapshots, 1, { isActive: () => false });
    expect(res.deleted).toBe(1);
    expect(snapshotFiles(dir)).toEqual([`${ids.oldIdle}.snapshot`]);
  });

  it("respects maxFilesPerPass and a missing directory", async () => {
    await seed(ids.oldIdle, 5);
    await seed(ids.young, 4);
    const rig = await startServer(true);
    const res = await sweepExpiredSnapshots(rig.snapshots, 1, { isActive: () => false, maxFilesPerPass: 1 });
    expect(res).toMatchObject({ deleted: 1, remaining: 1 });
    expect(snapshotFiles(dir)).toEqual([`${ids.young}.snapshot`]); // oldest first
    const missing = new SnapshotStore(path.join(dir, "nope"));
    expect(await sweepExpiredSnapshots(missing, 1, { isActive: () => false })).toEqual({ deleted: 0, remaining: 0, errors: 0 });
  });

  it("ignores files that are not snapshots (logs, temp files, other names)", async () => {
    await fs.writeFile(path.join(dir, `${OTHER}.log`), "x");
    await fs.writeFile(path.join(dir, "notes.snapshot"), "x");
    const rig = await startServer(true);
    const res = await sweepExpiredSnapshots(rig.snapshots, 0, { isActive: () => false, now: () => Date.now() + DAY });
    expect(res.deleted).toBe(0);
    expect(listing(dir)).toEqual(["notes.snapshot", `${OTHER}.log`].sort());
  });
});
