import { afterEach, describe, expect, it, vi } from "vitest";
import { PtyHostCore, type HostConn, type HostPty, type HostSpawnImpl } from "./host-core.js";
import { HOST_PROTOCOL_VERSION, readyProof, type HostFrame } from "./protocol.js";

const TOKEN = "t".repeat(40);

class FakePty implements HostPty {
  pid = 4242;
  written: string[] = [];
  killed = false;
  paused = false;
  private dataCb: (d: string) => void = () => {};
  private exitCb: (e: { exitCode: number; signal?: number }) => void = () => {};
  onData(cb: (d: string) => void) { this.dataCb = cb; }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void) { this.exitCb = cb; }
  write(d: string) { this.written.push(d); }
  resize() {}
  kill() { this.killed = true; }
  pause() { this.paused = true; }
  resume() { this.paused = false; }
  emit(d: string) { this.dataCb(d); }
  end(code = 0) { this.exitCb({ exitCode: code }); }
}

function conn(): HostConn & { frames: HostFrame[]; closed: boolean } {
  const c = { frames: [] as HostFrame[], closed: false, send(f: HostFrame) { c.frames.push(f); }, close() { c.closed = true; } };
  return c;
}

const spawnFrame = (over: Record<string, unknown> = {}) => ({
  t: "spawn", id: "s1", kind: "shell", program: "pwsh", args: [], cwd: "/ok",
  cols: 120, rows: 30, name: "xterm", env: {}, ...over,
});

function setup(idleMs = 60_000, orphanTtlMs = 0) {
  const ptys: FakePty[] = [];
  const spawn: HostSpawnImpl = () => { const p = new FakePty(); ptys.push(p); return p; };
  const onIdle = vi.fn();
  const core = new PtyHostCore({ spawn, token: TOKEN, hostVersion: "v1", idleMs, onIdle, orphanTtlMs, isDirectory: (p) => p === "/ok" });
  const c = conn();
  core.connect(c);
  return { core, c, ptys, onIdle };
}

function login(core: PtyHostCore, c: HostConn, keep = false) {
  core.handle(c, { t: "hello", token: TOKEN, protocol: HOST_PROTOCOL_VERSION, ...(keep ? { keep: true } : {}) });
}

afterEach(() => vi.useRealTimers());

// @covers FR-01.28
describe("PtyHostCore: access", () => {
  it("answers hello with ready and the session count", () => {
    const { core, c } = setup();
    login(core, c);
    expect(c.frames[0]).toMatchObject({ t: "ready", protocol: HOST_PROTOCOL_VERSION, hostVersion: "v1", sessions: 0 });
  });

  it("closes the connection on a wrong token or protocol", () => {
    const { core, c } = setup();
    core.handle(c, { t: "hello", token: "x".repeat(40), protocol: HOST_PROTOCOL_VERSION });
    expect(c.frames[0]).toMatchObject({ t: "error", code: "auth_failed" });
    expect(c.closed).toBe(true);
    const d = conn(); core.connect(d);
    core.handle(d, { t: "hello", token: TOKEN, protocol: HOST_PROTOCOL_VERSION + 1 });
    expect(d.closed).toBe(true);
  });

  it("refuses any frame before hello", () => {
    const { core, c, ptys } = setup();
    core.handle(c, spawnFrame());
    expect(c.frames[0]).toMatchObject({ t: "error", code: "not_authed" });
    expect(c.closed).toBe(true);
    expect(ptys).toHaveLength(0);
  });

  it("answers a malformed frame with bad_frame and keeps the connection", () => {
    const { core, c } = setup();
    login(core, c);
    core.handle(c, { t: "spawn" });
    expect(c.frames.at(-1)).toMatchObject({ t: "error", code: "bad_frame" });
    expect(c.closed).toBe(false);
  });
});

// @covers FR-01.28
describe("PtyHostCore: allowlist (rules 1 + 17)", () => {
  it.each([
    ["an arbitrary program as a shell", { program: "node" }],
    ["a shell given arguments", { args: ["-c", "evil"] }],
    ["a shell path that only ends like claude", { kind: "claude", program: "node" }],
    ["claude declared as a shell", { program: "claude" }],
  ])("rejects %s", (_name, over) => {
    const { core, c, ptys } = setup();
    login(core, c);
    core.handle(c, spawnFrame(over));
    expect(c.frames.at(-1)).toMatchObject({ t: "error", id: "s1", code: "program_rejected" });
    expect(ptys).toHaveLength(0);
  });

  it("accepts claude with an argv array and a whitelisted shell", () => {
    const { core, c, ptys } = setup();
    login(core, c);
    core.handle(c, spawnFrame({ id: "c1", kind: "claude", program: "claude.exe", args: ["--session-id", "u"] }));
    core.handle(c, spawnFrame({ id: "s1" }));
    expect(ptys).toHaveLength(2);
  });

  it("rejects an unusable cwd and a duplicate id", () => {
    const { core, c } = setup();
    login(core, c);
    core.handle(c, spawnFrame({ cwd: "/gone" }));
    expect(c.frames.at(-1)).toMatchObject({ code: "cwd_unusable" });
    core.handle(c, spawnFrame());
    core.handle(c, spawnFrame());
    expect(c.frames.at(-1)).toMatchObject({ code: "exists" });
  });

  it("reports a throwing native spawn as spawn_failed", () => {
    const core = new PtyHostCore({
      spawn: () => { throw new Error("boom"); }, token: TOKEN, hostVersion: "v", idleMs: 1000, onIdle: () => {}, isDirectory: () => true,
    });
    const c = conn(); core.connect(c); login(core, c);
    core.handle(c, spawnFrame());
    expect(c.frames.at(-1)).toMatchObject({ t: "error", code: "spawn_failed", message: "boom" });
  });
});

// @covers FR-01.28
describe("PtyHostCore: sessions", () => {
  it("routes output, input and exit for a session", () => {
    const { core, c, ptys } = setup();
    login(core, c);
    core.handle(c, spawnFrame());
    expect(c.frames.at(-1)).toEqual({ t: "spawned", id: "s1", pid: 4242 });
    ptys[0]!.emit("hello");
    expect(c.frames.at(-1)).toEqual({ t: "data", id: "s1", data: "hello" });
    core.handle(c, { t: "write", id: "s1", data: "ls\r" });
    expect(ptys[0]!.written).toEqual(["ls\r"]);
    ptys[0]!.end(3);
    expect(c.frames.at(-1)).toEqual({ t: "exit", id: "s1", exitCode: 3 });
    expect(core.sessionCount).toBe(0);
  });

  it("answers a frame for an unknown session with no_session", () => {
    const { core, c } = setup();
    login(core, c);
    core.handle(c, { t: "write", id: "nope", data: "x" });
    expect(c.frames.at(-1)).toMatchObject({ code: "no_session" });
  });

  it("lists sessions", () => {
    const { core, c } = setup();
    login(core, c);
    core.handle(c, spawnFrame());
    core.handle(c, { t: "resize", id: "s1", cols: 90, rows: 20 });
    core.handle(c, { t: "list" });
    expect(c.frames.at(-1)).toMatchObject({ t: "sessions", items: [{ id: "s1", cols: 90, rows: 20, kind: "shell" }] });
  });

  it("a connection WITHOUT keep takes its sessions down with it (also after a server crash)", () => {
    const { core, c, ptys } = setup();
    login(core, c);
    core.handle(c, spawnFrame());
    core.disconnect(c);
    expect(ptys[0]!.killed).toBe(true);
  });

  it("DETACHES a keep connection: the session lives on, output is dropped, a pause is undone", () => {
    const { core, c, ptys } = setup();
    login(core, c, true);
    core.handle(c, spawnFrame());
    core.handle(c, { t: "pause", id: "s1" });
    expect(ptys[0]!.paused).toBe(true);
    core.disconnect(c);
    expect(ptys[0]!.killed).toBe(false);
    expect(ptys[0]!.paused).toBe(false);
    expect(core.sessionCount).toBe(1);
    expect(() => ptys[0]!.emit("while nobody listens")).not.toThrow();
    expect(c.frames.some((f) => f.t === "data")).toBe(false);
  });
});

// @covers FR-01.28
describe("PtyHostCore: idle exit", () => {
  it("fires onIdle only when no session and no connection remain", () => {
    vi.useFakeTimers();
    const { core, c, ptys, onIdle } = setup(1000);
    login(core, c);
    core.handle(c, spawnFrame());
    core.disconnect(c);
    vi.advanceTimersByTime(5000);
    expect(onIdle).not.toHaveBeenCalled(); // a session is still alive
    ptys[0]!.end();
    vi.advanceTimersByTime(999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("a new connection cancels the idle countdown", () => {
    vi.useFakeTimers();
    const { core, c, onIdle } = setup(1000);
    core.disconnect(c);
    const d = conn();
    vi.advanceTimersByTime(500);
    core.connect(d);
    vi.advanceTimersByTime(5000);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

// @covers FR-01.28
describe("PtyHostCore: orphans", () => {
  it("ends a detached session after the orphan TTL, but not before", () => {
    vi.useFakeTimers();
    const { core, c, ptys } = setup(60_000, 1000);
    login(core, c, true);
    core.handle(c, spawnFrame());
    core.disconnect(c);
    vi.advanceTimersByTime(999);
    expect(ptys[0]!.killed).toBe(false);
    vi.advanceTimersByTime(2);
    expect(ptys[0]!.killed).toBe(true);
  });

  it("reports whether a connection has said hello", () => {
    const { core, c } = setup();
    expect(core.isAuthed(c)).toBe(false);
    login(core, c);
    expect(core.isAuthed(c)).toBe(true);
  });
});

// @covers FR-01.28
describe("PtyHostCore: proof, flow control, bounded orphans", () => {
  it("answers a hello that carries a nonce with the HMAC proof of the token", () => {
    const { core, c } = setup();
    core.handle(c, { t: "hello", token: TOKEN, protocol: HOST_PROTOCOL_VERSION, nonce: "abc" });
    expect(c.frames[0]).toMatchObject({ t: "ready", proof: readyProof(TOKEN, "abc") });
    expect(readyProof(TOKEN, "abc")).not.toBe(readyProof(TOKEN, "abd"));
    expect(readyProof(TOKEN, "abc")).not.toBe(readyProof("x".repeat(40), "abc"));
  });

  it("echoes the session id in bad_frame so the client can end a spawn that will never start", () => {
    const { core, c } = setup();
    login(core, c);
    core.handle(c, spawnFrame({ id: "bad", cols: 5000 }));
    expect(c.frames.at(-1)).toMatchObject({ t: "error", id: "bad", code: "bad_frame" });
  });

  it("throttle pauses the connection's ptys, drain resumes them, a client pause survives a drain", () => {
    const { core, c, ptys } = setup();
    login(core, c);
    core.handle(c, spawnFrame());
    core.throttle(c, true);
    expect(ptys[0]!.paused).toBe(true);
    core.throttle(c, false);
    expect(ptys[0]!.paused).toBe(false);
    core.handle(c, { t: "pause", id: "s1" });
    core.throttle(c, true);
    core.throttle(c, false);
    expect(ptys[0]!.paused).toBe(true); // the client's own pause is still in force
  });

  it("a non-keep disconnect whose kill is ignored cannot pin the host: it is killed again", () => {
    vi.useFakeTimers();
    const { core, c, ptys } = setup();
    login(core, c);
    core.handle(c, spawnFrame());
    const signals: Array<string | undefined> = [];
    ptys[0]!.kill = (sig?: string) => { signals.push(sig); };
    core.disconnect(c);
    expect(signals).toHaveLength(1);
    vi.advanceTimersByTime(10_001);
    expect(signals).toHaveLength(2);
    // the second kill escalates on POSIX (a child that ignores SIGHUP would otherwise pin the host)
    expect(signals[1]).toBe(process.platform === "win32" ? undefined : "SIGKILL");
  });
});
