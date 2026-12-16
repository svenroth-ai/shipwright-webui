import { randomUUID } from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HOST_SPAWN_FAILED_EXIT, HostLink, createHostSpawnFn } from "./host-client.js";
import { PtyHostCore, type HostConn, type HostPty, type HostSpawnImpl } from "./host-core.js";
import { LineSplitter, encodeFrame, tryParse, type HostFrame } from "./protocol.js";
import { probeHost } from "./host-launcher.js";
import { PtyManager } from "../terminal/pty-manager.js";

const TOKEN = "k".repeat(48);

class FakePty implements HostPty {
  pid = 7;
  written: string[] = [];
  killed = false;
  private dataCb: (d: string) => void = () => {};
  private exitCb: (e: { exitCode: number }) => void = () => {};
  onData(cb: (d: string) => void) { this.dataCb = cb; }
  onExit(cb: (e: { exitCode: number }) => void) { this.exitCb = cb; }
  write(d: string) { this.written.push(d); }
  resize() {}
  kill() { this.killed = true; this.exitCb({ exitCode: 0 }); }
  emit(d: string) { this.dataCb(d); }
}

const endpoint = (): string =>
  process.platform === "win32"
    ? `\\\\.\\pipe\\swtest-${randomUUID()}`
    : path.join(os.tmpdir(), `swtest-${randomUUID().slice(0, 8)}.sock`);

interface Rig {
  ep: string;
  ptys: FakePty[];
  core: PtyHostCore;
  server: net.Server;
  sockets: Set<net.Socket>;
}
const rigs: Rig[] = [];
const links: HostLink[] = [];

async function startRig(): Promise<Rig> {
  const ep = endpoint();
  const ptys: FakePty[] = [];
  const spawn: HostSpawnImpl = () => { const p = new FakePty(); ptys.push(p); return p; };
  const core = new PtyHostCore({ spawn, token: TOKEN, hostVersion: "t", idleMs: 60_000, onIdle: () => {}, isDirectory: () => true });
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    const conn: HostConn = {
      send: (f: HostFrame) => { if (!socket.destroyed) socket.write(encodeFrame(f)); },
      close: () => socket.end(),
    };
    core.connect(conn);
    const sp = new LineSplitter();
    socket.on("data", (c: string) => { for (const l of sp.push(c)) core.handle(conn, tryParse(l)); });
    socket.on("close", () => { sockets.delete(socket); core.disconnect(conn); });
    socket.on("error", () => socket.destroy());
  });
  await new Promise<void>((r) => server.listen(ep, r));
  const rig = { ep, ptys, core, server, sockets };
  rigs.push(rig);
  return rig;
}

function openLink(rig: Rig, token = TOKEN, onLost: (r: string) => void = () => {}, keep = false): HostLink {
  const link = new HostLink(() => net.createConnection(rig.ep), token, onLost, () => {}, undefined, keep);
  link.open();
  links.push(link);
  return link;
}

const until = async (cond: () => boolean, ms = 2000): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 10));
  }
};

afterEach(async () => {
  for (const l of links.splice(0)) l.close();
  for (const r of rigs.splice(0)) {
    for (const s of r.sockets) s.destroy();
    await new Promise<void>((res) => r.server.close(() => res()));
  }
});

// @covers FR-01.28
describe("host client <-> host over a real local socket", () => {
  it("spawns through the proxy handle: queued write, output, exit", async () => {
    const rig = await startRig();
    const spawn = createHostSpawnFn(openLink(rig));
    const handle = spawn("pwsh", [], { cwd: process.cwd(), cols: 100, rows: 20 });
    const out: string[] = [];
    let exit: { exitCode: number } | null = null;
    handle.onData((d) => out.push(d));
    handle.onExit((e) => { exit = e; });
    handle.write("echo hi\r"); // sent before the host answered hello: must be queued, not lost

    await until(() => rig.ptys.length === 1 && rig.ptys[0]!.written.length === 1);
    expect(rig.ptys[0]!.written).toEqual(["echo hi\r"]);
    rig.ptys[0]!.emit("hi");
    await until(() => out.length === 1);
    expect(out).toEqual(["hi"]);
    handle.kill();
    await until(() => exit !== null);
    expect(exit).toMatchObject({ exitCode: 0 });
  });

  it("turns a host-side spawn refusal into onExit(HOST_SPAWN_FAILED_EXIT)", async () => {
    const rig = await startRig();
    const spawn = createHostSpawnFn(openLink(rig));
    const handle = spawn("node", [], { cwd: process.cwd() }); // not on the allowlist
    let exit: { exitCode: number } | null = null;
    handle.onExit((e) => { exit = e; });
    await until(() => exit !== null);
    expect(exit).toEqual({ exitCode: HOST_SPAWN_FAILED_EXIT });
    expect(rig.ptys).toHaveLength(0);
  });

  it("detach keeps the session alive in the host (nothing is killed)", async () => {
    const rig = await startRig();
    const link = openLink(rig, TOKEN, () => {}, true);
    const handle = createHostSpawnFn(link)("pwsh", [], { cwd: process.cwd() });
    let exited = false;
    handle.onExit(() => { exited = true; });
    await until(() => rig.ptys.length === 1);
    link.close();
    await until(() => rig.sockets.size === 0);
    expect(rig.ptys[0]!.killed).toBe(false);
    expect(rig.core.sessionCount).toBe(1);
    expect(exited).toBe(false); // a deliberate detach is silent
  });

  it("without keep, closing the link ends the host's sessions (what a server-owned pty always did)", async () => {
    const rig = await startRig();
    const link = openLink(rig);
    createHostSpawnFn(link)("pwsh", [], { cwd: process.cwd() });
    await until(() => rig.ptys.length === 1);
    link.close();
    await until(() => rig.ptys[0]!.killed);
    expect(rig.core.sessionCount).toBe(0);
  });

  it("a failed control op does NOT report the session as exited (it still runs in the host)", async () => {
    const rig = await startRig();
    const link = openLink(rig);
    const handle = createHostSpawnFn(link)("pwsh", [], { cwd: process.cwd() });
    let exit: unknown = null;
    handle.onExit((e) => { exit = e; });
    await until(() => rig.ptys.length === 1);
    let writeAttempts = 0;
    rig.ptys[0]!.write = () => { writeAttempts++; throw new Error("EPIPE"); };
    handle.write("x");
    await until(() => writeAttempts === 1); // the host really tried (and failed) -> op_failed was sent back
    await new Promise((r) => setTimeout(r, 100));
    expect(exit).toBeNull();
    expect(rig.core.sessionCount).toBe(1);
  });

  it("a lost host connection ends the proxies (the server must not keep a dead handle)", async () => {
    const rig = await startRig();
    let lost = "";
    const handle = createHostSpawnFn(openLink(rig, TOKEN, (r) => { lost = r; }))("pwsh", [], { cwd: process.cwd() });
    let exit: { exitCode: number } | null = null;
    handle.onExit((e) => { exit = e; });
    await until(() => rig.ptys.length === 1);
    for (const s of rig.sockets) s.destroy();
    await until(() => exit !== null);
    expect(exit).toEqual({ exitCode: HOST_SPAWN_FAILED_EXIT });
    expect(lost).toMatch(/closed/);
  });

  it("the UNCHANGED PtyManager runs on the host link (subscribers get output, kill ends it)", async () => {
    const rig = await startRig();
    const mgr = new PtyManager({ spawn: createHostSpawnFn(openLink(rig)) });
    const meta = mgr.spawn("task-1", { shell: "pwsh", cwd: process.cwd() });
    expect(meta).toMatchObject({ taskId: "task-1", shellKind: "pwsh" });
    const seen: string[] = [];
    mgr.subscribe("task-1", (d: string) => seen.push(d));
    await until(() => rig.ptys.length === 1);
    rig.ptys[0]!.emit("prompt>");
    await until(() => seen.length === 1);
    expect(seen).toEqual(["prompt>"]);
    mgr.write("task-1", "dir\r");
    await until(() => rig.ptys[0]!.written.length > 0);
    await mgr.kill("task-1");
    expect(rig.ptys[0]!.killed).toBe(true);
    expect(mgr.getLiveTaskIds().size).toBe(0);
  });

  it("a host that never answers hello ends queued proxies within the deadline (no silent hang)", async () => {
    const ep = endpoint();
    const accepted: net.Socket[] = [];
    const silent = net.createServer((sock) => { accepted.push(sock); sock.on("error", () => {}); /* accept, never answer */ });
    await new Promise<void>((r) => silent.listen(ep, r));
    try {
      let lost = "";
      const link = new HostLink(() => net.createConnection(ep), TOKEN, (r) => { lost = r; }, () => {}, 150);
      link.open();
      links.push(link);
      const handle = createHostSpawnFn(link)("pwsh", [], { cwd: process.cwd() });
      handle.write("typed before the host answered\r");
      let exit: { exitCode: number } | null = null;
      handle.onExit((e) => { exit = e; });
      await until(() => exit !== null);
      expect(exit).toEqual({ exitCode: HOST_SPAWN_FAILED_EXIT });
      expect(lost).toMatch(/hello/);
    } finally {
      for (const sock of accepted) sock.destroy();
      await new Promise<void>((r) => silent.close(() => r()));
    }
  });

  it("a dead link refuses the next spawn synchronously (PtyManager turns it into PtySpawnFailedError)", async () => {
    const rig = await startRig();
    const link = openLink(rig);
    const spawn = createHostSpawnFn(link);
    spawn("pwsh", [], { cwd: process.cwd() });
    await until(() => rig.ptys.length === 1);
    for (const s of rig.sockets) s.destroy();
    await until(() => link.isDead);
    expect(() => spawn("pwsh", [], { cwd: process.cwd() })).toThrow(/link is down/);
  });

  it("reports the number of sessions already alive in the host on ready", async () => {
    const rig = await startRig();
    createHostSpawnFn(openLink(rig))("pwsh", [], { cwd: process.cwd() });
    await until(() => rig.ptys.length === 1);
    let seen = -1;
    const second = new HostLink(() => net.createConnection(rig.ep), TOKEN, () => {}, (n) => { seen = n; });
    second.open();
    links.push(second);
    await until(() => seen >= 0);
    expect(seen).toBe(1);
  });

  it("a spawn the host rejects as malformed ends the proxy instead of leaving it hanging", async () => {
    const rig = await startRig();
    const handle = createHostSpawnFn(openLink(rig))("pwsh", [], { cwd: process.cwd(), cols: 5000 });
    let exit: { exitCode: number } | null = null;
    handle.onExit((e) => { exit = e; });
    await until(() => exit !== null);
    expect(exit).toEqual({ exitCode: HOST_SPAWN_FAILED_EXIT });
    expect(rig.ptys).toHaveLength(0);
  });

  it("an impostor on the endpoint (no token proof) gets NOTHING: queued spawn frames are never sent", async () => {
    const ep = endpoint();
    const received: string[] = [];
    const accepted: net.Socket[] = [];
    const impostor = net.createServer((sock) => {
      accepted.push(sock);
      sock.setEncoding("utf8");
      sock.on("error", () => {});
      sock.on("data", (c: string) => {
        received.push(c);
        // pretends to be the host: answers the hello with a challenge whose proof it cannot compute
        if (received.length === 1) sock.write(encodeFrame({ t: "challenge", nonce: "n".repeat(32), proof: "00".repeat(32) }));
      });
    });
    await new Promise<void>((r) => impostor.listen(ep, r));
    try {
      let lost = "";
      const link = new HostLink(() => net.createConnection(ep), TOKEN, (r) => { lost = r; });
      link.open();
      links.push(link);
      const handle = createHostSpawnFn(link)("pwsh", [], { cwd: process.cwd() });
      let exit: { exitCode: number } | null = null;
      handle.onExit((e) => { exit = e; });
      await until(() => exit !== null);
      expect(lost).toMatch(/prove the token/);
      await new Promise((r) => setTimeout(r, 100));
      const all = received.join("");
      expect(all).toContain('"t":"hello"');
      expect(all).not.toContain(TOKEN); // the token itself never goes on the wire
      expect(all).not.toContain('"t":"auth"'); // and the impostor gets no answer to its challenge
      expect(all).not.toContain('"t":"spawn"'); // the spawn frame (with the server environment) never left
    } finally {
      for (const s of accepted) s.destroy();
      await new Promise<void>((r) => impostor.close(() => r()));
    }
  });

  it("a host that answers hello with a bare ready (no challenge) is refused by link and probe", async () => {
    const ep = endpoint();
    const received: string[] = [];
    const accepted: net.Socket[] = [];
    const fake = net.createServer((sock) => {
      accepted.push(sock);
      sock.setEncoding("utf8");
      sock.on("error", () => {});
      sock.on("data", (c: string) => {
        received.push(c);
        sock.write(encodeFrame({ t: "ready", protocol: 2, hostVersion: "x", sessions: 0 }));
      });
    });
    await new Promise<void>((r) => fake.listen(ep, r));
    try {
      expect(await probeHost(ep, TOKEN)).toMatchObject({ ok: false, reason: "no_proof" });
      let lost = "";
      const link = new HostLink(() => net.createConnection(ep), TOKEN, (r) => { lost = r; });
      link.open();
      links.push(link);
      const handle = createHostSpawnFn(link)("pwsh", [], { cwd: process.cwd() });
      let exit: { exitCode: number } | null = null;
      handle.onExit((e) => { exit = e; });
      await until(() => exit !== null);
      expect(lost).toMatch(/skipped the proof/);
      expect(received.join("")).not.toContain('"t":"spawn"');
    } finally {
      for (const s of accepted) s.destroy();
      await new Promise<void>((r) => fake.close(() => r()));
    }
  });

  it("a challenge with a missing or non-string proof is a clean refusal, not a thrown error", async () => {
    const ep = endpoint();
    const accepted: net.Socket[] = [];
    const fake = net.createServer((sock) => {
      accepted.push(sock);
      sock.setEncoding("utf8");
      sock.on("error", () => {});
      sock.on("data", () => sock.write('{"t":"challenge","nonce":"n","proof":1}\n{"t":"challenge"}\n'));
    });
    await new Promise<void>((r) => fake.listen(ep, r));
    try {
      expect(await probeHost(ep, TOKEN)).toMatchObject({ ok: false, reason: "no_proof" });
    } finally {
      for (const s of accepted) s.destroy();
      await new Promise<void>((r) => fake.close(() => r()));
    }
  });

  it("shutdown parity: PtyManager teardown + link close on a non-keep link runs the onExit side effects", async () => {
    const rig = await startRig();
    const link = openLink(rig);
    const exited: string[] = [];
    const mgr = new PtyManager({ spawn: createHostSpawnFn(link) });
    mgr.setExitListener((taskId) => exited.push(taskId));
    mgr.spawn("task-9", { shell: "pwsh", cwd: process.cwd() });
    await until(() => rig.ptys.length === 1);
    mgr.killAll(); // what endSessions runs first
    link.close(); // then detaches
    await until(() => exited.length === 1);
    expect(exited).toEqual(["task-9"]);
    await until(() => rig.ptys[0]!.killed); // the host ended the session too
  });

  it("probeHost: ok with the token, refused with a wrong one, ENOENT when no host runs", async () => {
    const rig = await startRig();
    expect(await probeHost(rig.ep, TOKEN)).toEqual({ ok: true });
    expect(await probeHost(rig.ep, "z".repeat(48))).toMatchObject({ ok: false });
    expect(await probeHost(endpoint(), TOKEN)).toMatchObject({ ok: false, reason: "ENOENT" });
  });
});
