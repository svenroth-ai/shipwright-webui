/*
 * pty-manager.adopt-history.test.ts — a re-adopted pty (PTY host keep mode) must replay its history.
 *
 * The previous server held the history in its in-memory headless mirror; the new server's mirror
 * starts empty. The WS attach replay is live-mirror first (ADR-092), so without seeding the mirror
 * the client got a blank grid and could not scroll until the next output. The raw output the
 * previous server persisted (scrollback log) is the only history left, so adopt() replays it into
 * the new mirror, synchronously, before any live chunk can arrive.
 *
 * @covers FR-01.28
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";
import { ScrollbackStore } from "./scrollback-store.js";
import { SnapshotStore } from "./snapshot-store.js";

const TASK = "9aeb2c2d-92dd-4240-8af3-1fc53b8c84cb";
const INFO = { program: "pwsh", cwd: process.cwd(), cols: 80, rows: 10, kind: "shell" as const };

interface FakePty extends PtyHandleApi {
  emit(data: string): void;
}

function fakePty(): FakePty {
  const data: Array<(s: string) => void> = [];
  return {
    onData(cb) { data.push(cb); return { dispose() {} }; },
    onExit() { return { dispose() {} }; },
    write() {}, resize() {}, kill() {}, pause() {}, resume() {},
    emit(d) { for (const l of data) l(d); },
  };
}

describe("PtyManager.adopt - history replay", () => {
  let dir: string;
  let scrollback: ScrollbackStore;
  let snapshot: SnapshotStore;

  beforeEach(async () => {
    dir = fsSync.mkdtempSync(path.join(os.tmpdir(), "pty-adopt-history-"));
    scrollback = new ScrollbackStore(dir, { maxBytesPerTask: 1 << 20 });
    await scrollback.init();
    snapshot = new SnapshotStore(dir);
    await snapshot.init();
  });

  afterEach(async () => {
    await scrollback.shutdown();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const manager = () =>
    new PtyManager({
      spawn: () => fakePty(),
      scrollbackStore: scrollback,
      headlessMirrorEnabled: true,
      snapshotStore: snapshot,
      idleTimeoutMs: 60_000,
    });

  const lines = (n: number) => Array.from({ length: n }, (_, i) => `history line ${i + 1}\r\n`).join("");

  // @covers FR-01.28
  it("replays the previous server's output into the live mirror", async () => {
    scrollback.append(TASK, Buffer.from(lines(40), "utf8")); // far more than the 10 visible rows
    const mgr = manager();
    mgr.adopt(TASK, fakePty(), INFO);

    const snap = await mgr.serializeMirrorIfLive(TASK);
    expect(snap?.data).toContain("history line 1\r\n"); // scrolled off the viewport: only the scrollback holds it
    expect(snap?.data).toContain("history line 40");
  });

  // @covers FR-01.28
  it("shows live output that arrives right after the adopt once, after the history", async () => {
    scrollback.append(TASK, Buffer.from(lines(3), "utf8"));
    const mgr = manager();
    const pty = fakePty();
    mgr.adopt(TASK, pty, INFO);
    // The chunk is logged (as pty-manager does) and mirrored: the history was read before it existed, so it is not in it.
    const live = "live after adopt\r\n";
    scrollback.append(TASK, Buffer.from(live, "utf8"));
    pty.emit(live);

    const data = (await mgr.serializeMirrorIfLive(TASK))?.data ?? "";
    expect(data.split("live after adopt").length - 1).toBe(1);
    expect(data.split("history line 3").length - 1).toBe(1);
    expect(data.indexOf("live after adopt")).toBeGreaterThan(data.indexOf("history line 3"));
  });

  // @covers FR-01.28
  it("shows output the host buffered before the adopt once, after the history (HostLink flushes it inside onData)", async () => {
    scrollback.append(TASK, Buffer.from(lines(3), "utf8"));
    const mgr = manager();
    // Like HostLink.handleFor: the early chunks go to the callback synchronously when it subscribes.
    const early = ["early one\r\n", "early two\r\n"];
    const pty = fakePty();
    const subscribe = pty.onData.bind(pty);
    pty.onData = (cb) => { const d = subscribe(cb); for (const c of early) cb(c); return d; };
    mgr.adopt(TASK, pty, INFO);

    const data = (await mgr.serializeMirrorIfLive(TASK))?.data ?? "";
    for (const text of ["early one", "early two", "history line 3"]) expect(data.split(text).length - 1).toBe(1);
    expect(data.indexOf("early one")).toBeGreaterThan(data.indexOf("history line 3"));
    expect(data.indexOf("early two")).toBeGreaterThan(data.indexOf("early one"));
  });

  // @covers FR-01.28
  it("replays only the current lifetime: a full-screen mode an earlier, killed pty left behind is not carried over", async () => {
    const spawnWith = (pty: FakePty) =>
      new PtyManager({ spawn: () => pty, scrollbackStore: scrollback, headlessMirrorEnabled: true, snapshotStore: snapshot, idleTimeoutMs: 60_000 });
    // Lifetime 1 dies inside a full-screen program (alt screen + mouse tracking): the server is gone, no clean exit.
    const first = fakePty();
    spawnWith(first).spawn(TASK, { cwd: process.cwd(), shell: "bash" });
    first.emit("\x1b[?1049h\x1b[?1000h\x1b[?1006hold frame\r\n");
    // Lifetime 2 is a plain shell that printed one line; then the server restarts and adopts it.
    const second = fakePty();
    spawnWith(second).spawn(TASK, { cwd: process.cwd(), shell: "bash" });
    second.emit("plain line one\r\n");

    const mgr = manager();
    mgr.adopt(TASK, fakePty(), INFO);
    const data = (await mgr.serializeMirrorIfLive(TASK))?.data ?? "";
    expect(data).toContain("plain line one");
    expect(data).not.toContain("old frame");
    expect(data).not.toContain("?1049h");
    expect(data).not.toContain("?1000h");
  });

  // @covers FR-01.28
  it("a respawned pty that printed nothing yet still starts its own lifetime", async () => {
    const spawnWith = (pty: FakePty) =>
      new PtyManager({ spawn: () => pty, scrollbackStore: scrollback, headlessMirrorEnabled: true, snapshotStore: snapshot, idleTimeoutMs: 60_000 });
    const first = fakePty();
    spawnWith(first).spawn(TASK, { cwd: process.cwd(), shell: "bash" });
    first.emit("\x1b[?1049h\x1b[?1000hold frame\r\n");
    spawnWith(fakePty()).spawn(TASK, { cwd: process.cwd(), shell: "bash" }); // the shell is still starting: no output yet

    const mgr = manager();
    mgr.adopt(TASK, fakePty(), INFO);
    const data = (await mgr.serializeMirrorIfLive(TASK))?.data ?? "";
    expect(data).not.toContain("old frame");
    expect(data).not.toContain("?1049h");
  });

  // @covers FR-01.28
  it("replays a log written before the marker existed whole", async () => {
    scrollback.append(TASK, Buffer.from(lines(3), "utf8"));
    const mgr = manager();
    mgr.adopt(TASK, fakePty(), INFO);
    expect((await mgr.serializeMirrorIfLive(TASK))?.data ?? "").toContain("history line 1");
  });

  // @covers FR-01.28
  it("does not swallow live output when the log ends inside an escape sequence", async () => {
    scrollback.append(TASK, Buffer.from("line before\r\n\x1b]0;half a tit", "utf8")); // cut inside an OSC title
    const mgr = manager();
    const pty = fakePty();
    mgr.adopt(TASK, pty, INFO);
    pty.emit("visible after\r\n");

    const data = (await mgr.serializeMirrorIfLive(TASK))?.data ?? "";
    expect(data).toContain("line before");
    expect(data).toContain("visible after");
  });

  // @covers FR-01.28
  it("adopts without history when there is no scrollback log", async () => {
    const mgr = manager();
    expect(mgr.adopt(TASK, fakePty(), INFO)).not.toBeNull();
    const snap = await mgr.serializeMirrorIfLive(TASK);
    expect(snap).not.toBeNull(); // an empty grid, as before - never a failure
  });

  // @covers FR-01.28
  it("does not seed a freshly spawned pty (only adopt replays the log)", async () => {
    scrollback.append(TASK, Buffer.from(lines(3), "utf8"));
    const mgr = new PtyManager({
      spawn: () => fakePty(),
      scrollbackStore: scrollback,
      headlessMirrorEnabled: true,
      snapshotStore: snapshot,
      idleTimeoutMs: 60_000,
    });
    mgr.spawn(TASK, { cwd: process.cwd(), shell: "bash" });
    const snap = await mgr.serializeMirrorIfLive(TASK);
    expect(snap?.data ?? "").not.toContain("history line");
  });
});
