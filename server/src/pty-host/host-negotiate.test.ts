import { randomUUID } from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PtyHostCore, type HostConn, type HostPty, type HostSpawnImpl } from "./host-core.js";
import { HostLink } from "./host-client.js";
import { negotiateHost } from "./host-launcher.js";
import { LineSplitter, encodeFrame, tryParse, type HostFrame } from "./protocol.js";

const TOKEN = "k".repeat(48);
const endpoint = (): string =>
  process.platform === "win32" ? `\\\\.\\pipe\\swneg-${randomUUID()}` : path.join(os.tmpdir(), `swneg-${randomUUID().slice(0, 8)}.sock`);
const servers: net.Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); });

/** A host core behind a socket. `legacy` answers any hello except protocol 3 like a protocol-3 host did: auth_failed, then close. */
function serve(legacy: boolean, token = TOKEN): { ep: string; hellos: number[] } {
  const ep = endpoint();
  const hellos: number[] = [];
  const spawn: HostSpawnImpl = () => ({ pid: 1, onData() {}, onExit() {}, write() {}, resize() {}, kill() {} }) as HostPty;
  const core = new PtyHostCore({ spawn, token, hostVersion: "t", idleMs: 60_000, onIdle: () => {}, isDirectory: () => true });
  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    const conn: HostConn = { send: (f: HostFrame) => { if (!socket.destroyed) socket.write(encodeFrame(f)); }, close: () => socket.end() };
    core.connect(conn);
    const sp = new LineSplitter();
    socket.on("data", (c: string) => {
      for (const l of sp.push(c)) {
        const f = tryParse(l) as { t?: string; protocol?: number } | undefined;
        if (f?.t === "hello") hellos.push(f.protocol ?? -1);
        if (legacy && f?.t === "hello" && f.protocol !== 3) { conn.send({ t: "error", code: "auth_failed", message: "hello rejected" }); conn.close(); return; }
        core.handle(conn, f);
      }
    });
    socket.on("close", () => core.disconnect(conn));
    socket.on("error", () => socket.destroy());
  });
  server.listen(ep);
  servers.push(server);
  return { ep, hellos };
}
const ready = (ep: string, token: string, protocol: number): Promise<string> =>
  new Promise((resolve) => {
    const link = new HostLink(() => net.createConnection(ep), token, (r) => resolve(`lost: ${r}`), (n) => { resolve(`ready ${n}`); link.close(); }, 2000, false, () => {}, protocol);
    link.open();
  });

// @covers FR-01.28
describe("protocol negotiation", () => {
  it("a current host is used at the newest protocol with ONE hello", async () => {
    const h = serve(false);
    expect(await negotiateHost(h.ep, TOKEN)).toMatchObject({ ok: true, protocol: 4 });
    expect(h.hellos).toEqual([4]);
  });

  it("a host of the previous protocol refuses the first hello at once and is used at protocol 3", async () => {
    const h = serve(true);
    expect(await negotiateHost(h.ep, TOKEN)).toMatchObject({ ok: true, protocol: 3 });
    expect(h.hellos).toEqual([4, 3]);
  });

  it("a wrong token fails after the challenge and never cycles through versions", async () => {
    const h = serve(false, "z".repeat(48));
    expect(await negotiateHost(h.ep, TOKEN)).toMatchObject({ ok: false, reason: "no_proof" });
    expect(h.hellos).toEqual([4]);
  });

  it("no host at all: the endpoint answers ENOENT/ECONNREFUSED (the signal for 'gone'), without retries", async () => {
    const r = await negotiateHost(endpoint(), TOKEN);
    expect(r.ok).toBe(false);
    expect(["ENOENT", "ECONNREFUSED"]).toContain((r as { reason: string }).reason);
  });

  it("a link must speak the version it negotiated: a host answering ready with another protocol is a lost link", async () => {
    const h = serve(true);
    expect(await ready(h.ep, TOKEN, 3)).toBe("ready 0");
    expect(await ready(h.ep, TOKEN, 4)).toMatch(/^lost/); // this legacy host refuses protocol 4 at hello
  });
});
