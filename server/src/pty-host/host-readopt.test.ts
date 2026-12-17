import { mkdtempSync } from "node:fs";
/*
 * Re-adoption: a session that outlived its server is found by key, taken over by the next
 * server through the real HostLink + PtyHostCore, and works like a freshly spawned pty.
 */
import { randomUUID } from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostLink, createHostSpawnFn } from "./host-client.js";
import { PtyHostCore, type HostConn, type HostPty, type HostSpawnImpl } from "./host-core.js";
import { HOST_PROTOCOL_VERSION, LineSplitter, clientMac, encodeFrame, tryParse, type HostFrame } from "./protocol.js";
import { adoptAll } from "./host-adopt.js";
import { selectPtySpawn } from "./select-pty-spawn.js";
import type { HostHandle } from "./host-launcher.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";

const TOKEN = "r".repeat(48);

class FakePty implements HostPty {
  pid = 11;
  written: string[] = [];
  killed = false;
  resized: Array<[number, number]> = [];
  private dataCb: (d: string) => void = () => {};
  private exitCb: (e: { exitCode: number }) => void = () => {};
  onData(cb: (d: string) => void) { this.dataCb = cb; }
  onExit(cb: (e: { exitCode: number }) => void) { this.exitCb = cb; }
  write(d: string) { this.written.push(d); }
  resize(c: number, r: number) { this.resized.push([c, r]); }
  kill() { this.killed = true; this.exitCb({ exitCode: 0 }); }
  emit(d: string) { this.dataCb(d); }
}

const ep = (): string =>
  process.platform === "win32" ? `\\\\.\\pipe\\swre-${randomUUID()}` : path.join(os.tmpdir(), `swre-${randomUUID().slice(0, 8)}.sock`);

const cleanup: Array<() => void> = [];
afterEach(() => { for (const c of cleanup.splice(0)) c(); vi.useRealTimers(); });

async function rig(orphanTtlMs = 0) {
  const endpoint = ep();
  const ptys: FakePty[] = [];
  const spawn: HostSpawnImpl = () => { const p = new FakePty(); ptys.push(p); return p; };
  const core = new PtyHostCore({ spawn, token: TOKEN, hostVersion: "t", idleMs: 60_000, onIdle: () => {}, isDirectory: () => true, orphanTtlMs });
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    const conn: HostConn = { send: (f: HostFrame) => { if (!socket.destroyed) socket.write(encodeFrame(f)); }, close: () => socket.end() };
    core.connect(conn);
    const sp = new LineSplitter();
    socket.on("data", (c: string) => { for (const l of sp.push(c)) core.handle(conn, tryParse(l)); });
    socket.on("close", () => { sockets.delete(socket); core.disconnect(conn); });
    socket.on("error", () => socket.destroy());
  });
  await new Promise<void>((r) => server.listen(endpoint, r));
  cleanup.push(() => { for (const s of sockets) s.destroy(); server.close(); });
  const open = async (keep = true): Promise<HostLink> => {
    const link = new HostLink(() => net.createConnection(endpoint), TOKEN, () => {}, () => {}, undefined, keep);
    link.open();
    cleanup.push(() => link.close());
    await vi.waitFor(() => expect((link as unknown as { ready: boolean }).ready).toBe(true), { timeout: 3000 });
    return link;
  };
  return { core, ptys, open };
}

// @covers FR-01.28
describe("PTY host re-adoption", () => {
  it("a new server lists a detached session by its key and takes it over; data and input flow again", async () => {
    const r = await rig();
    const first = await r.open();
    createHostSpawnFn(first)("pwsh", [], { cwd: "/ok", key: "task-1" });
    await vi.waitFor(() => expect(r.ptys).toHaveLength(1));
    first.close(); // the old server goes away; keep=true detaches
    await vi.waitFor(() => expect(r.core.sessionCount).toBe(1));

    const second = await r.open();
    let items = await second.listSessions();
    // the host notices the old connection's close a moment after the old server is gone
    await vi.waitFor(async () => { items = await second.listSessions(); expect(items[0]).toMatchObject({ owned: false }); }, { timeout: 3000 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "task-1", owned: false });
    const pty = await second.adopt(items[0]!, 90, 33);
    expect(typeof pty).toBe("object"); // a handle, not "refused" / "timeout"
    const seen: string[] = [];
    pty!.onData((d) => seen.push(d));
    r.ptys[0]!.emit("hello again");
    await vi.waitFor(() => expect(seen).toEqual(["hello again"]));
    pty!.write("ls\r");
    await vi.waitFor(() => expect(r.ptys[0]!.written).toEqual(["ls\r"]));
    expect(r.ptys[0]!.resized.at(-1)).toEqual([90, 33]);
  });

  it("a second spawn for a task whose session is still running in the host is refused (key_busy), also while detached", async () => {
    const r = await rig();
    const first = await r.open();
    createHostSpawnFn(first)("pwsh", [], { cwd: "/ok", key: "task-dup" });
    await vi.waitFor(() => expect(r.ptys).toHaveLength(1));
    first.close();
    const second = await r.open();
    const exits: number[] = [];
    createHostSpawnFn(second)("pwsh", [], { cwd: "/ok", key: "task-dup" }).onExit((e) => exits.push(e.exitCode));
    await vi.waitFor(() => expect(exits).toEqual([-1]));
    expect(r.ptys).toHaveLength(1); // no second pty was started
  });

  it("key_busy also covers a session this connection owns without a handle (late attach); a kill lifts it", async () => {
    const r = await rig();
    const link = await r.open();
    createHostSpawnFn(link)("pwsh", [], { cwd: "/ok", key: "task-own" });
    await vi.waitFor(() => expect(r.ptys).toHaveLength(1));
    const exits: number[] = [];
    createHostSpawnFn(link)("pwsh", [], { cwd: "/ok", key: "task-own" }).onExit((e) => exits.push(e.exitCode));
    await vi.waitFor(() => expect(exits).toEqual([-1])); // twin refused
    expect(r.ptys).toHaveLength(1);
    const [info] = await link.listSessions();
    link.send({ t: "kill", id: info!.id }); // owner kills; the fake pty exit is still in flight
    r.ptys[0]!.kill = () => { r.ptys[0]!.killed = true; }; // exit not delivered yet
    createHostSpawnFn(link)("pwsh", [], { cwd: "/ok", key: "task-own" });
    await vi.waitFor(() => expect(r.ptys).toHaveLength(2));
  });

  it("refuses a session another live connection owns, and one that no longer exists", async () => {
    const r = await rig();
    const owner = await r.open();
    createHostSpawnFn(owner)("pwsh", [], { cwd: "/ok", key: "task-2" });
    await vi.waitFor(() => expect(r.ptys).toHaveLength(1));
    const other = await r.open();
    const [info] = await other.listSessions();
    expect(info).toMatchObject({ owned: true });
    expect(await other.adopt(info!, 80, 24)).toBe("refused");
    expect(await other.adopt({ ...info!, id: "ghost" }, 80, 24)).toBe("refused");
  });

  it("listSessions resolves empty on a silent host instead of hanging the boot", async () => {
    vi.useFakeTimers();
    const link = new HostLink(() => new net.Socket(), TOKEN);
    const p = link.listSessions();
    await vi.advanceTimersByTimeAsync(5_001);
    expect(await p).toEqual([]);
  });

  it("re-adopting cancels the orphan timer, so the session is not ended later", () => {
    vi.useFakeTimers();
    const ptys: FakePty[] = [];
    const core = new PtyHostCore({
      spawn: () => { const p = new FakePty(); ptys.push(p); return p; },
      token: TOKEN, hostVersion: "t", idleMs: 60_000, onIdle: () => {}, isDirectory: () => true, orphanTtlMs: 1000,
    });
    const mkConn = () => {
      const frames: HostFrame[] = [];
      const c: HostConn = { send: (f) => void frames.push(f), close: () => {} };
      core.connect(c);
      const cn = "client-nonce-0123456789";
      core.handle(c, { t: "hello", protocol: HOST_PROTOCOL_VERSION, nonce: cn, keep: true });
      const ch = frames.at(-1) as { nonce: string };
      core.handle(c, { t: "auth", mac: clientMac(TOKEN, cn, ch.nonce) });
      return { c, frames };
    };
    const one = mkConn();
    core.handle(one.c, { t: "spawn", id: "s", kind: "shell", program: "pwsh", args: [], cwd: "/ok", cols: 80, rows: 24, name: "x", env: {}, key: "k" });
    core.disconnect(one.c); // detach: orphan timer armed (1 s)
    const two = mkConn();
    core.handle(two.c, { t: "attach", id: "s", cols: 100, rows: 40 });
    expect(two.frames.at(-1)).toMatchObject({ t: "attached", info: { id: "s", key: "k", cols: 100, rows: 40 } });
    vi.advanceTimersByTime(5000);
    expect(ptys[0]!.killed).toBe(false);
    expect(core.sessionCount).toBe(1);
  });

  it("PtyManager.adopt registers the pty like a spawn, refuses a second pty for the task and a disallowed program", () => {
    const fake = { onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write: vi.fn(), resize() {}, kill() {} } as PtyHandleApi;
    const mgr = new PtyManager({ spawn: () => fake });
    const info = { program: "pwsh", cwd: "/ok", cols: 100, rows: 30, kind: "shell" as const };
    expect(mgr.adopt("t1", fake, info)).toMatchObject({ taskId: "t1", shell: "pwsh" });
    expect(mgr.get("t1")).toBeDefined();
    expect(mgr.adopt("t1", fake, info)).toBeNull();
    expect(mgr.adopt("t2", fake, { ...info, program: "/bin/evil" })).toBeNull();
    expect(mgr.adopt("t3", fake, { ...info, kind: "claude", program: "pwsh" })).toBeNull();
  });

  it("an adopted shell counts as launched: the first attach reports a prior writer (no second claude on a live TUI)", () => {
    const fake = { onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} } as PtyHandleApi;
    const mgr = new PtyManager({ spawn: () => fake });
    mgr.adopt("t1", fake, { program: "pwsh", cwd: "/ok", cols: 100, rows: 30, kind: "shell" });
    expect(mgr.attach("t1", {}).hadPriorWriter).toBe(true);
  });

  it("output and the exit of an adopted session that arrive before PtyManager subscribes are replayed, not lost", async () => {
    const r = await rig();
    const first = await r.open();
    createHostSpawnFn(first)("pwsh", [], { cwd: "/ok", key: "task-early" });
    await vi.waitFor(() => expect(r.ptys).toHaveLength(1));
    first.close();
    const second = await r.open();
    let info: Awaited<ReturnType<HostLink["listSessions"]>>[number] | undefined;
    await vi.waitFor(async () => { info = (await second.listSessions())[0]; expect(info?.owned).toBe(false); }, { timeout: 3000 });
    const pty = await second.adopt(info!, 80, 24);
    r.ptys[0]!.emit("early output");
    r.ptys[0]!.kill(); // exits before anyone subscribed
    await new Promise((res) => setTimeout(res, 100));
    const seen: string[] = [];
    let exited = false;
    pty!.onData((d) => seen.push(d));
    pty!.onExit(() => { exited = true; });
    expect(seen).toEqual(["early output"]);
    expect(exited).toBe(true);
  });

  it("adoptAll: a refused session only skips itself, a timeout ends the attempt, owned ones are retried once, unkeyed ones ignored", async () => {
    const info = (id: string, over: Record<string, unknown> = {}) => ({ id, pid: 1, kind: "shell" as const, program: "pwsh", cwd: "/ok", cols: 80, rows: 24, key: `k-${id}`, ...over });
    const handle = { onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} } as PtyHandleApi;
    const answers: Record<string, PtyHandleApi | "refused" | "timeout"> = { a: "refused", b: handle, c: "timeout", d: handle };
    let listCalls = 0;
    const link = {
      listSessions: async () => (++listCalls, [info("a"), info("nokey", { key: "" }), info("b"), info("o", { owned: true }), info("c"), info("d")]),
      adopt: async (i: { id: string }) => answers[i.id] ?? "refused",
    };
    const got = await adoptAll(link, 1);
    expect(got.map((g) => g.info.id)).toEqual(["b"]); // a refused (skipped), b adopted, c timed out -> d never tried
    expect(listCalls).toBe(1);

    const owned = { listSessions: vi.fn(async () => [info("o", { owned: true })]), adopt: vi.fn(async () => handle) };
    expect(await adoptAll(owned, 1)).toEqual([]);
    expect(owned.listSessions).toHaveBeenCalledTimes(2); // one retry round for a still-owned session
    expect(owned.adopt).not.toHaveBeenCalled();
  });

  it("adoptSessions does not register a key no task owns, and kills that pty", async () => {
    const mk = (): PtyHandleApi & { kill: ReturnType<typeof vi.fn> } =>
      ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill: vi.fn() }) as never;
    const gone = mk();
    const handle: HostHandle = {
      spawn: () => mk(), isDead: () => false, detach: () => {}, listSessions: async () => [], adoptOne: async () => "refused",
      adoptDetached: async () => [{ info: { id: "x", pid: 1, kind: "shell", program: "pwsh", cwd: "/ok", cols: 80, rows: 24, key: "deleted-task" }, pty: gone }],
    };
    const choice = await selectPtySpawn({ enabled: true, keepSessions: true, dataDir: mkdtempSync(path.join(os.tmpdir(), "readopt-")), distDir: "y", log: () => {}, inProcess: async () => () => mk(), connectHost: async () => handle });
    const mgr = new PtyManager({ spawn: () => mk() });
    expect(await choice.adoptSessions(mgr, () => false)).toEqual([]);
    expect(gone.kill).toHaveBeenCalled();
    expect(mgr.get("deleted-task")).toBeUndefined();
  });

  it("adopt: a host that answers after the timeout yields \"timeout\", no handle, a warning, and no throw; a lost link settles pending attaches", async () => {
    vi.useFakeTimers();
    const warn = vi.fn();
    const sock = new net.Socket();
    const link = new HostLink(() => sock, TOKEN, () => {}, () => {}, undefined, true, warn);
    const info = { id: "s", pid: 1, kind: "shell" as const, program: "pwsh", cwd: "/ok", cols: 80, rows: 24, key: "k" };
    (link as unknown as { ready: boolean; proven: boolean }).ready = true;
    (link as unknown as { ready: boolean; proven: boolean }).proven = true;
    (link as unknown as { socket: net.Socket }).socket = Object.assign(new net.Socket(), { write: () => true });
    const p = link.adopt(info, 80, 24);
    await vi.advanceTimersByTimeAsync(5_001);
    expect(await p).toBe("timeout");
    (link as unknown as { onFrame(f: unknown): void }).onFrame({ t: "attached", info });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("after the adopt timeout"));
    const p2 = link.adopt({ ...info, id: "s2" }, 80, 24);
    (link as unknown as { lost(r: string): void }).lost("gone");
    expect(await p2).toBe("timeout");
  });

  it("PtyManager.adopt returns null and leaves no entry when the session already exited (replayed exit)", () => {
    const dead = { onData: () => ({ dispose() {} }), onExit: (cb: () => void) => { cb(); return { dispose() {} }; }, write() {}, resize() {}, kill() {} } as unknown as PtyHandleApi;
    const mgr = new PtyManager({ spawn: () => dead });
    expect(mgr.adopt("t9", dead, { program: "pwsh", cwd: "/ok", cols: 80, rows: 24, kind: "shell" })).toBeNull();
    expect(mgr.get("t9")).toBeUndefined();
  });

  it("selectPtySpawn.adoptSessions adopts what the host hands over and kills duplicates", async () => {
    const mk = (): PtyHandleApi & { kill: ReturnType<typeof vi.fn> } =>
      ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill: vi.fn() }) as never;
    const a = mk(); const dup = mk();
    const info = (key: string) => ({ id: key, pid: 1, kind: "shell" as const, program: "pwsh", cwd: "/ok", cols: 80, rows: 24, key });
    const handle: HostHandle = {
      spawn: () => mk(), isDead: () => false, detach: () => {}, listSessions: async () => [], adoptOne: async () => "refused",
      adoptDetached: async () => [{ info: info("t1"), pty: a }, { info: info("t1"), pty: dup }],
    };
    const choice = await selectPtySpawn({ enabled: true, keepSessions: true, dataDir: mkdtempSync(path.join(os.tmpdir(), "readopt-")), distDir: "y", log: () => {}, inProcess: async () => () => mk(), connectHost: async () => handle });
    const mgr = new PtyManager({ spawn: () => mk() });
    expect(await choice.adoptSessions(mgr)).toEqual(["t1"]);
    expect(dup.kill).toHaveBeenCalled();
    expect(a.kill).not.toHaveBeenCalled();
    const off = await selectPtySpawn({ enabled: false, dataDir: mkdtempSync(path.join(os.tmpdir(), "readopt-")), distDir: "y", inProcess: async () => () => mk() });
    expect(await off.adoptSessions(mgr)).toEqual([]);
  });
});
