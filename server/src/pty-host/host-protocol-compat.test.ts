import { afterEach, describe, expect, it, vi } from "vitest";
import { PtyHostCore, type HostConn, type HostPty, type HostSpawnImpl } from "./host-core.js";
import {
  HOST_PROTOCOL_VERSION, SUPPORTED_PROTOCOLS, clientMac, encodeFrame, hostProof, validateClientFrame, type HostFrame,
} from "./protocol.js";

const TOKEN = "t".repeat(40);
const CN = "client-nonce-0123456789";

class FakePty implements HostPty {
  pid = 7;
  killed = 0;
  private exitCb: (e: { exitCode: number }) => void = () => {};
  onData() {}
  onExit(cb: (e: { exitCode: number }) => void) { this.exitCb = cb; }
  write() {}
  resize() {}
  kill() { this.killed++; }
  end() { this.exitCb({ exitCode: 0 }); }
}

function conn(): HostConn & { frames: HostFrame[]; closed: boolean } {
  const c = { frames: [] as HostFrame[], closed: false, send(f: HostFrame) { c.frames.push(f); }, close() { c.closed = true; } };
  return c;
}

function setup() {
  const ptys: FakePty[] = [];
  const spawn: HostSpawnImpl = () => { const p = new FakePty(); ptys.push(p); return p; };
  const core = new PtyHostCore({ spawn, token: TOKEN, hostVersion: "v", idleMs: 60_000, onIdle: () => {}, orphanTtlMs: 0, isDirectory: () => true });
  const c = conn();
  core.connect(c);
  return { core, c, ptys };
}

function login(core: PtyHostCore, c: ReturnType<typeof conn>, protocol: number) {
  core.handle(c, { t: "hello", protocol, nonce: CN });
  const ch = c.frames.at(-1) as { t: string; nonce: string } | undefined;
  if (ch?.t === "challenge") core.handle(c, { t: "auth", mac: clientMac(TOKEN, CN, ch.nonce) });
}

afterEach(() => vi.useRealTimers());

// @covers FR-01.28
describe("protocol compatibility", () => {
  it("lists the current protocol first and the previous one as supported", () => {
    expect(SUPPORTED_PROTOCOLS[0]).toBe(HOST_PROTOCOL_VERSION);
    expect(SUPPORTED_PROTOCOLS).toContain(3);
  });

  it("serves a client that speaks the previous protocol and answers ready with that version", () => {
    const { core, c } = setup();
    login(core, c, 3);
    expect(c.frames.at(-1)).toMatchObject({ t: "ready", protocol: 3 });
    expect(c.closed).toBe(false);
  });

  it("answers an unsupported protocol with protocol_mismatch and the host protocol, before any challenge", () => {
    const { core, c } = setup();
    core.handle(c, { t: "hello", protocol: 99, nonce: CN });
    expect(c.frames).toEqual([expect.objectContaining({ t: "error", code: "protocol_mismatch", hostProtocol: HOST_PROTOCOL_VERSION })]);
    expect(c.closed).toBe(true);
  });

  it("keeps a wrong token distinct: auth_failed after the challenge", () => {
    const { core, c } = setup();
    core.handle(c, { t: "hello", protocol: HOST_PROTOCOL_VERSION, nonce: CN });
    core.handle(c, { t: "auth", mac: "0".repeat(64) });
    expect(c.frames.at(-1)).toMatchObject({ t: "error", code: "auth_failed" });
  });

  it("pins the handshake frames (a change here strands every older server)", () => {
    expect(encodeFrame({ t: "hello", protocol: 4, nonce: CN })).toBe(`{"t":"hello","protocol":4,"nonce":"${CN}"}\n`);
    expect(validateClientFrame({ t: "hello", protocol: 3, nonce: CN, keep: true })).toEqual({ t: "hello", protocol: 3, nonce: CN, keep: true });
    expect(validateClientFrame({ t: "auth", mac: "ab" })).toEqual({ t: "auth", mac: "ab" });
    const { core, c } = setup();
    core.handle(c, { t: "hello", protocol: 4, nonce: CN });
    const ch = c.frames[0] as { t: string; nonce: string; proof: string };
    expect(Object.keys(ch).sort()).toEqual(["nonce", "proof", "t"]);
    expect(ch.proof).toBe(hostProof(TOKEN, CN));
    core.handle(c, { t: "auth", mac: clientMac(TOKEN, CN, ch.nonce) });
    expect(Object.keys(c.frames[1] as object).sort()).toEqual(["hostVersion", "protocol", "sessions", "t"]);
  });
});

// @covers FR-01.28
describe("killRequested grace", () => {
  it("lets the key go again after the grace period when the child survives the kill", () => {
    vi.useFakeTimers();
    const { core, c, ptys } = setup();
    login(core, c, HOST_PROTOCOL_VERSION);
    const sp = (id: string) => ({ t: "spawn", id, kind: "shell", program: "pwsh", args: [], cwd: "/ok", cols: 80, rows: 24, name: "x", env: {}, key: "task-1" });
    core.handle(c, sp("a"));
    core.handle(c, { t: "kill", id: "a" });
    core.handle(c, sp("b")); // allowed while the exit is in flight
    expect(ptys).toHaveLength(2);
    core.handle(c, { t: "kill", id: "b" });
    ptys[1]!.end();
    vi.advanceTimersByTime(60_000); // "a" ignored the kill and still runs
    core.handle(c, sp("c"));
    expect(c.frames.at(-1)).toMatchObject({ t: "error", code: "key_busy" });
  });
});
