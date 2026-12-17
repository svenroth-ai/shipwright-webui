/*
 * FR-01.28 - the three promises about saved terminal history, observed on DISK.
 *
 * Every assertion lists the scrollback directory after the action (a snapshot is the file
 * `<taskId>.snapshot`; its temp files are `<taskId>.snapshot.tmp-*`), never the store API, so a mock cannot
 * pass. Real PtyManager + real HeadlessMirror + real ScrollbackStore/SnapshotStore + the real clear route and
 * WS handler; only the OS pty is faked.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PtyManager, type PtyHandleApi, type PtySpawnFn } from "./pty-manager.js";
import { ScrollbackStore } from "./scrollback-store.js";
import { SnapshotStore } from "./snapshot-store.js";
import { sweepExpiredSnapshots } from "./snapshot-sweep.js";
import { createTerminalRoutes } from "./routes.js";
import { buildWsHandlers, type ValidatedWsUpgradeContext } from "./ws-upgrade-handler.js";
import { diskReplayStore } from "./terminal-history.js";
import { makeStore, makeTask, makeWs, readSent, type MockWs } from "./ws-upgrade-handler.fixtures.js";
import type { SdkSessionsStore, ExternalTask } from "../core/sdk-sessions-store.js";

const TASK = "aaaaaaaa-bbbb-cccc-dddd-000000000001";
const OLD = "OLD_SCREEN_MARKER_7Q2X";
const NEW = "NEW_SCREEN_MARKER_4K8Z";
const DAY = 24 * 60 * 60 * 1000;
const delay = (ms = 200): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface FakePty extends PtyHandleApi { __emit(d: string): void }
function makeSpawn(): { fn: PtySpawnFn; last: () => FakePty } {
  let last: FakePty | undefined;
  return {
    fn: () => {
      const dataL: Array<(s: string) => void> = [];
      const exitL: Array<(e: { exitCode: number }) => void> = [];
      last = {
        onData: (cb) => (dataL.push(cb), { dispose() {} }),
        onExit: (cb) => (exitL.push(cb), { dispose() {} }),
        write() {}, resize() {}, pause() {}, resume() {},
        kill: () => exitL.forEach((l) => l({ exitCode: 0 })),
        __emit: (d) => dataL.forEach((l) => l(d)),
      };
      return last;
    },
    last: () => last!,
  };
}

/** The directory as a sorted file listing - the observable under test. */
const listing = (dir: string): string[] => (fsSync.existsSync(dir) ? fsSync.readdirSync(dir).sort() : []);
const snapshotFiles = (dir: string): string[] => listing(dir).filter((n) => n.includes(".snapshot"));
const logFiles = (dir: string): string[] => listing(dir).filter((n) => /\.log(\.1)?$/.test(n));
const readSnapshotRaw = (dir: string, id = TASK): string => fsSync.readFileSync(path.join(dir, `${id}.snapshot`), "utf8");

const task = (cwd: string): ExternalTask => ({
  taskId: TASK, sessionUuid: "00000000-0000-0000-0000-000000000001", cwd, pluginDirs: [], state: "active", title: "t",
  projectId: "unassigned", createdAt: "2026-12-17T00:00:00.000Z",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, firstJsonlObservedAt: "2026-12-17T00:00:00.000Z",
}) as ExternalTask;

let dir = "";
let cwd = "";
beforeEach(() => {
  dir = fsSync.mkdtempSync(path.join(os.tmpdir(), "term-history-"));
  cwd = fsSync.mkdtempSync(path.join(os.tmpdir(), "term-history-cwd-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(cwd, { recursive: true, force: true });
});

interface Rig {
  mgr: PtyManager;
  scrollback: ScrollbackStore;
  snapshots: SnapshotStore;
  spawn: ReturnType<typeof makeSpawn>;
  app: Hono;
  /** Attach through the real WS handler; resolves with the replay frame's screen data (undefined = no frame). */
  attach: () => Promise<{ ws: MockWs; handlers: ReturnType<typeof buildWsHandlers>; replay: string | undefined }>;
}

/** One server lifetime. `historyOn` mirrors index.ts: scrollback max bytes 0 means history off. */
async function startServer(historyOn: boolean, taskState: "active" | "done" = "active"): Promise<Rig> {
  const scrollback = new ScrollbackStore(dir, { maxBytesPerTask: historyOn ? 4096 : 0 });
  await scrollback.init();
  const snapshots = new SnapshotStore(dir);
  if (historyOn) await snapshots.init(); // history off never creates the directory (index.ts)
  const spawn = makeSpawn();
  const mgr = new PtyManager({
    spawn: spawn.fn, scrollbackStore: scrollback, headlessMirrorEnabled: true, snapshotStore: snapshots,
    expectedTerminalVersion: undefined, idleTimeoutMs: 60_000, watchdogEnabled: false,
  });
  const sessions = { get: (id: string) => (id === TASK ? task(cwd) : undefined), patch: () => {}, persist: async () => {} } as unknown as SdkSessionsStore;
  const upgrade = (() => (async (c) => c.body(null, 101)) as MiddlewareHandler) as never;
  const app = new Hono();
  createTerminalRoutes({ store: sessions, ptyManager: mgr, upgradeWebSocket: upgrade, allowedOrigins: () => true, resolveShell: () => "bash", scrollbackStore: scrollback, snapshotStore: snapshots })(app);
  const attach: Rig["attach"] = async () => {
    const ws = makeWs();
    const ctx: ValidatedWsUpgradeContext = {
      taskId: TASK, task: makeTask({ taskId: TASK, state: taskState }), trustedCwd: cwd, ptyManager: mgr,
      store: makeStore() as unknown as ValidatedWsUpgradeContext["store"], scrollbackStore: scrollback,
      // exactly what routes.ts hands the handler
      snapshotStore: diskReplayStore(scrollback, snapshots), retentionDays: 1, scrollbackDirHint: dir, resolveShell: () => "bash",
    };
    const handlers = buildWsHandlers(ctx);
    handlers.onOpen?.({} as Event, ws as never);
    await delay(250);
    const frame = readSent(ws).find((s) => (s as { type?: string }).type === "replay_snapshot") as { data?: string } | undefined;
    return { ws, handlers, replay: frame?.data };
  };
  return { mgr, scrollback, snapshots, spawn, app, attach };
}

const clearViaRoute = (rig: Rig, id = TASK): Promise<Response> =>
  Promise.resolve(rig.app.request(`/api/terminal/${id}/clear-scrollback`, { method: "POST", headers: { origin: "http://127.0.0.1" } }));

/** Park the next snapshot read (the gap inside writeSnapshotPreservingLarger) until `release()`; `writes` counts snapshot writes that reach the store. */
function parkNextRead(rig: Rig): { reached: Promise<void>; release: () => void; writes: () => number } {
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  let markReached = () => {};
  const reached = new Promise<void>((r) => { markReached = r; });
  let writes = 0;
  const read = rig.snapshots.read.bind(rig.snapshots);
  const write = rig.snapshots.write.bind(rig.snapshots);
  let parked = false;
  rig.snapshots.read = async (id: string) => { if (!parked) { parked = true; markReached(); await gate; } return read(id); };
  rig.snapshots.write = async (id: string, payload: Parameters<typeof write>[1]) => { writes++; return write(id, payload); };
  return { reached, release, writes: () => writes };
}

// @covers FR-01.28
describe("history off writes nothing to disk", () => {
  it("output, detach and stop leave the directory without any snapshot or log; the running terminal still restores live", async () => {
    const rig = await startServer(false);
    rig.mgr.spawn(TASK, { cwd, shell: "bash" });
    rig.spawn.last().__emit(`${NEW}\r\n`);
    await delay();
    const first = await rig.attach();
    expect(first.replay, "live in-memory restore of a running terminal stays").toContain(NEW);
    first.handlers.onClose?.({} as CloseEvent, first.ws as never); // last detach -> flushMirrorSnapshot
    await delay();
    expect(snapshotFiles(dir), "no snapshot after detach").toEqual([]);
    await rig.mgr.kill(TASK); // finalize path
    await delay();
    expect(listing(dir), "directory is completely empty after stop").toEqual([]);
  });

  it("transition enabled -> disabled -> restart: the old snapshot is neither rewritten nor replayed, new output adds nothing", async () => {
    // lifetime 1: history on
    const on = await startServer(true);
    on.mgr.spawn(TASK, { cwd, shell: "bash" });
    on.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    await on.mgr.flushMirrorSnapshot(TASK);
    await on.mgr.kill(TASK);
    await delay();
    expect(snapshotFiles(dir)).toEqual([`${TASK}.snapshot`]);
    expect(logFiles(dir)).toEqual([`${TASK}.log`]);
    const before = readSnapshotRaw(dir);
    expect(before).toContain(OLD);
    // lifetime 2: restarted with history off, same directory
    const off = await startServer(false);
    off.mgr.spawn(TASK, { cwd, shell: "bash" });
    off.spawn.last().__emit(`${NEW}\r\n`);
    await delay();
    const a = await off.attach();
    expect(a.replay ?? "", "history from before the switch is NOT replayed").not.toContain(OLD);
    expect(a.replay ?? "", "live output of this lifetime is").toContain(NEW);
    a.handlers.onClose?.({} as CloseEvent, a.ws as never);
    await delay();
    await off.mgr.kill(TASK);
    await delay();
    expect(snapshotFiles(dir), "no new or temp snapshot file appeared").toEqual([`${TASK}.snapshot`]);
    expect(readSnapshotRaw(dir), "the old snapshot is byte-identical (not rewritten)").toBe(before);
    // the pre-switch snapshot is cleaned up by retention, also while history is off
    const swept = await sweepExpiredSnapshots(off.snapshots, 1, { isActive: () => false, now: () => Date.now() + 2 * DAY });
    expect(swept.deleted).toBe(1);
    expect(snapshotFiles(dir)).toEqual([]);
  });
});

// @covers FR-01.28
describe("Clear history wipes the snapshot and the live screen", () => {
  it("terminal not running: the snapshot file is gone and the next attach replays nothing", async () => {
    const on = await startServer(true);
    on.mgr.spawn(TASK, { cwd, shell: "bash" });
    on.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    await on.mgr.flushMirrorSnapshot(TASK);
    await on.mgr.kill(TASK);
    await delay();
    expect(snapshotFiles(dir)).toEqual([`${TASK}.snapshot`]);
    const res = await clearViaRoute(on);
    expect(res.status).toBe(204);
    expect(listing(dir), "snapshot and logs both gone").toEqual([]);
    expect(on.scrollback.readSync(TASK), "nothing a re-adopted terminal could replay from the log").toBe("");
    const done = await startServer(true, "done"); // replay-only attach: no pty, disk only
    const a = await done.attach();
    expect(a.replay).toBeUndefined();
  });

  it("terminal running: next attach shows nothing from before the clear, and a later detach does not write the old screen back", async () => {
    const rig = await startServer(true);
    rig.mgr.spawn(TASK, { cwd, shell: "bash" });
    rig.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    await rig.mgr.flushMirrorSnapshot(TASK);
    expect(readSnapshotRaw(dir)).toContain(OLD);
    expect((await clearViaRoute(rig)).status).toBe(204);
    expect(listing(dir), "disk is clean right after the clear").toEqual([]);
    const a = await rig.attach();
    expect(a.replay, "a replay frame arrived").toBeDefined();
    expect(a.replay ?? "", "live attach shows nothing from before the clear").not.toContain(OLD);
    a.handlers.onClose?.({} as CloseEvent, a.ws as never); // detach -> flush
    await delay();
    for (const f of snapshotFiles(dir)) expect(fsSync.readFileSync(path.join(dir, f), "utf8")).not.toContain(OLD);
    // output after the clear is history again
    rig.spawn.last().__emit(`${NEW}\r\n`);
    await delay();
    await rig.mgr.flushMirrorSnapshot(TASK);
    const raw = readSnapshotRaw(dir);
    expect(raw).toContain(NEW);
    expect(raw).not.toContain(OLD);
    await rig.mgr.kill(TASK);
  });

  it("clear wins against a snapshot write already in flight (detach flush, then clear at once)", async () => {
    const rig = await startServer(true);
    rig.mgr.spawn(TASK, { cwd, shell: "bash" });
    rig.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    const parked = parkNextRead(rig);
    const flush = rig.mgr.flushMirrorSnapshot(TASK); // serialized the old screen, now parked before its write
    await parked.reached;
    expect((await clearViaRoute(rig)).status).toBe(204); // the clear runs to completion while the write is parked
    parked.release();
    await flush;
    await delay();
    expect(parked.writes(), "the fence stopped the parked write before it reached the store").toBe(0);
    expect(snapshotFiles(dir)).toEqual([]);
    await rig.mgr.kill(TASK);
  });

  it("clear wins against the exit snapshot of a terminal that is stopping at the same moment", async () => {
    const rig = await startServer(true);
    rig.mgr.spawn(TASK, { cwd, shell: "bash" });
    rig.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    const parked = parkNextRead(rig);
    const stopping = rig.mgr.kill(TASK); // finalize serialized the old screen, now parked before its write
    await parked.reached;
    expect((await clearViaRoute(rig)).status).toBe(204);
    parked.release();
    await stopping;
    await delay();
    expect(parked.writes(), "the fence stopped the exit write").toBe(0);
    expect(snapshotFiles(dir)).toEqual([]);
  });

  it("history off: clear still removes a snapshot left from before the switch and does not create files", async () => {
    const on = await startServer(true);
    on.mgr.spawn(TASK, { cwd, shell: "bash" });
    on.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    await on.mgr.flushMirrorSnapshot(TASK);
    await on.mgr.kill(TASK);
    await delay();
    const off = await startServer(false);
    expect((await clearViaRoute(off)).status).toBe(204);
    // The log of the earlier lifetime stays: ScrollbackStore is a no-op while history is off (its documented disabled mode, not part of this unit).
    expect(listing(dir)).toEqual([`${TASK}.log`]);
  });

  it("history off and no directory at all: clear answers 204 and does not create the directory", async () => {
    await fs.rm(dir, { recursive: true, force: true });
    const off = await startServer(false);
    expect((await clearViaRoute(off)).status).toBe(204);
    expect(fsSync.existsSync(dir), "no directory was created just to clear").toBe(false);
    const a = await off.attach(); // replay path with no directory at all
    expect(a.replay ?? "").not.toContain(OLD);
    expect(fsSync.existsSync(dir), "attach does not create it either").toBe(false);
  });

  it("a failing log clear does not leave the snapshot behind and the failure is reported", async () => {
    const rig = await startServer(true);
    rig.mgr.spawn(TASK, { cwd, shell: "bash" });
    rig.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    await rig.mgr.flushMirrorSnapshot(TASK);
    expect(snapshotFiles(dir)).toEqual([`${TASK}.snapshot`]);
    rig.scrollback.clear = async () => { throw Object.assign(new Error("EBUSY"), { code: "EBUSY" }); };
    expect((await clearViaRoute(rig)).status).toBe(500);
    expect(snapshotFiles(dir), "snapshot wiped although the log clear failed").toEqual([]);
    await rig.mgr.kill(TASK);
  });

  it("an invalid task id is refused with 400 and nothing is touched", async () => {
    const rig = await startServer(true);
    await rig.attach();
    rig.spawn.last().__emit(`${OLD}\r\n`);
    await delay();
    await rig.mgr.flushMirrorSnapshot(TASK);
    const before = snapshotFiles(dir);
    expect((await clearViaRoute(rig, "not-a-uuid")).status).toBe(400);
    expect(snapshotFiles(dir), "an invalid id touched the directory").toEqual(before);
    await rig.mgr.kill(TASK);
  });
});
