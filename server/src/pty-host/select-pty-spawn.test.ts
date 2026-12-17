import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PtyHandleApi, PtySpawnFn } from "../terminal/pty-manager.js";
import { selectPtySpawn } from "./select-pty-spawn.js";
import type { HostHandle } from "./host-launcher.js";
import type { HostInspection } from "./stranded-guard.js";

const fakeHandle = (tag: string): PtyHandleApi =>
  Object.assign({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }, { tag }) as PtyHandleApi;

function setup(over: { connect?: () => Promise<HostHandle>; enabled?: boolean; keepSessions?: boolean; inspect?: () => Promise<HostInspection> } = {}) {
  const inProc: PtySpawnFn = vi.fn(() => fakeHandle("in-process"));
  const hostSpawn: PtySpawnFn = vi.fn(() => fakeHandle("hosted"));
  let dead = false;
  const detach = vi.fn();
  const handle: HostHandle = { spawn: hostSpawn, isDead: () => dead, detach, adoptDetached: async () => [], listSessions: async () => [], adoptOne: async () => "refused" };
  const connectHost = vi.fn(over.connect ?? (async () => handle));
  const log = vi.fn();
  const choice = selectPtySpawn({
    enabled: over.enabled ?? true, keepSessions: over.keepSessions, dataDir: tmp(), distDir: "y", log,
    inProcess: async () => inProc, connectHost, inspectHost: over.inspect,
  });
  return { choice, inProc, hostSpawn, connectHost, log, detach, kill: () => { dead = true; } };
}
const opts = { cwd: "." };
const made: string[] = [];
function tmp(): string { const d = mkdtempSync(path.join(os.tmpdir(), "sel-pty-")); made.push(d); return d; }
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });

// @covers FR-01.28
describe("selectPtySpawn", () => {
  it("default OFF: never touches the host, in-process spawn, shutdown kills", async () => {
    const t = setup({ enabled: false });
    const c = await t.choice;
    expect(c.hosted).toBe(false);
    c.spawn("pwsh", [], opts);
    expect(t.inProc).toHaveBeenCalledTimes(1);
    expect(t.connectHost).not.toHaveBeenCalled();
    const killAll = vi.fn();
    c.endSessions(killAll);
    expect(killAll).toHaveBeenCalledTimes(1);
  });

  it("falls back to in-process at boot when the host cannot be reached, and says why", async () => {
    const t = setup({ connect: async () => { throw new Error("did not come up"); } });
    const c = await t.choice;
    expect(c.hosted).toBe(false);
    expect(t.log).toHaveBeenCalledWith(expect.stringContaining("did not come up"));
    c.spawn("pwsh", [], opts);
    expect(t.inProc).toHaveBeenCalledTimes(1);
  });

  it("hosted, default policy: shutdown runs the SAME teardown as in-process (killAll) and detaches", async () => {
    const t = setup();
    const c = await t.choice;
    c.spawn("pwsh", [], opts);
    expect(t.hostSpawn).toHaveBeenCalledTimes(1);
    const killAll = vi.fn();
    c.endSessions(killAll);
    expect(killAll).toHaveBeenCalledTimes(1);
    expect(t.detach).toHaveBeenCalledTimes(1);
  });

  it("a spawn that races the link death still gets an in-process terminal", async () => {
    const t = setup();
    (t.hostSpawn as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error("pty host link is down"); });
    const c = await t.choice;
    const h = c.spawn("pwsh", [], opts);
    expect(h).toBeDefined();
    expect(t.inProc).toHaveBeenCalledTimes(1);
  });

  it("endSessions is idempotent: shutdown() and the process exit handler both call it, and the second call must not tear down kept sessions", async () => {
    const t = setup({ keepSessions: true });
    const c = await t.choice;
    const killAll = vi.fn();
    c.endSessions(killAll);
    c.endSessions(killAll);
    expect(killAll).not.toHaveBeenCalled();
    expect(t.detach).toHaveBeenCalledTimes(1);
  });

  it("hosted with keepSessions: shutdown only detaches (the sessions live on in the host)", async () => {
    const t = setup({ keepSessions: true });
    const c = await t.choice;
    const killAll = vi.fn();
    c.endSessions(killAll);
    expect(t.detach).toHaveBeenCalledTimes(1);
    expect(killAll).not.toHaveBeenCalled();
  });

  it("forwards its logger to the launcher (the surviving-sessions warning must be audible)", async () => {
    const t = setup();
    await t.choice;
    expect(t.connectHost).toHaveBeenCalledWith(expect.objectContaining({ log: t.log }));
  });

  it("host lost AFTER boot: new terminals start in-process, and shutdown kills them", async () => {
    const t = setup();
    const c = await t.choice;
    t.kill();
    c.spawn("pwsh", [], opts);
    expect(t.hostSpawn).not.toHaveBeenCalled();
    expect(t.inProc).toHaveBeenCalledTimes(1);
    expect(t.log).toHaveBeenCalledWith(expect.stringContaining("host link is gone"));
    const killAll = vi.fn();
    c.endSessions(killAll);
    expect(killAll).toHaveBeenCalledTimes(1);
  });

  it("keep mode: after the host link is lost a task whose pty was kept there gets no in-process twin; other tasks fall back", async () => {
    const t = setup({ keepSessions: true });
    const c = await t.choice;
    c.spawn("pwsh", [], { cwd: ".", key: "task-a" });
    expect(t.hostSpawn).toHaveBeenCalledTimes(1);
    t.kill(); // link lost
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-a" })).toThrow(/may still be running in the terminal host/);
    expect(t.inProc).not.toHaveBeenCalled();
    c.spawn("pwsh", [], { cwd: ".", key: "task-b" });
    expect(t.inProc).toHaveBeenCalledTimes(1);
  });

  // A refused spawn may be key_busy, so the task is guarded until the host's own list shows no session of it; after that the fallback runs.
  it("keep mode: a spawn the host refused (exit -1 on a live link) does not block the in-process fallback later", async () => {
    let exitCb: (e: { exitCode: number }) => void = () => {};
    const t = setup({ keepSessions: true, inspect: async () => ({ status: "alive", sessions: [] }) });
    (t.hostSpawn as unknown as { mockImplementation(f: () => PtyHandleApi): void }).mockImplementation(() =>
      ({ onData: () => ({ dispose() {} }), onExit: (cb: typeof exitCb) => { exitCb = cb; return { dispose() {} }; }, write() {}, resize() {}, kill() {} }) as PtyHandleApi);
    const c = await t.choice;
    c.spawn("pwsh", [], { cwd: ".", key: "task-r" });
    exitCb({ exitCode: -1 }); // refused by the host, link still alive
    t.kill();
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-r" })).toThrow(/may still be running/); // might be key_busy
    await c.ensureTerminalAllowed("task-r"); // the host holds nothing for it
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-r" })).not.toThrow();
    expect(t.inProc).toHaveBeenCalledTimes(1);
  });

  it("keep mode: kill, respawn, then the OLD pty exits late - the task stays guarded after link loss", async () => {
    const exits: Array<(e: { exitCode: number }) => void> = [];
    const t = setup({ keepSessions: true });
    (t.hostSpawn as unknown as { mockImplementation(f: () => PtyHandleApi): void }).mockImplementation(() =>
      ({ onData: () => ({ dispose() {} }), onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose() {} }; }, write() {}, resize() {}, kill() {} }) as PtyHandleApi);
    const c = await t.choice;
    c.spawn("pwsh", [], { cwd: ".", key: "task-k" }); // A
    c.spawn("pwsh", [], { cwd: ".", key: "task-k" }); // B (A was killed in between)
    exits[0]!({ exitCode: 0 }); // A's late natural exit
    t.kill();
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-k" })).toThrow(/may still be running in the terminal host/);
    expect(t.inProc).not.toHaveBeenCalled();
  });

  it("keep mode: a refused spawn (key_busy) replaces the tracked pty, but the earlier live pty keeps the task guarded", async () => {
    const exits: Array<(e: { exitCode: number }) => void> = [];
    const t = setup({ keepSessions: true });
    (t.hostSpawn as unknown as { mockImplementation(f: () => PtyHandleApi): void }).mockImplementation(() =>
      ({ onData: () => ({ dispose() {} }), onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose() {} }; }, write() {}, resize() {}, kill() {} }) as PtyHandleApi);
    const c = await t.choice;
    c.spawn("pwsh", [], { cwd: ".", key: "task-b" }); // A, alive in the host
    c.spawn("pwsh", [], { cwd: ".", key: "task-b" }); // B, refused with key_busy
    exits[1]!({ exitCode: -1 });
    t.kill();
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-b" })).toThrow(/may still be running in the terminal host/);
  });

  it("without keep mode nothing is adopted", async () => {
    const t = setup();
    const c = await t.choice;
    expect(await c.adoptSessions({ adopt: () => null })).toEqual([]);
  });
});
