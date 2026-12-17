import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HOST_FILES, ensureEndpointDir, hostEndpoint, hostPaths, readOrCreateToken } from "./host-runtime.js";
import { connectOrStartHost } from "./host-launcher.js";
import { HOST_PROTOCOL_VERSION, LineSplitter, encodeFrame, hostProof, tryParse, type HostFrame } from "./protocol.js";

const dirs: string[] = [];
const servers: net.Server[] = [];
const conns = new Set<net.Socket>();
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "swlc-"));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  for (const c of conns) c.destroy();
  conns.clear();
  for (const s of servers.splice(0)) await new Promise<void>((r) => { s.close(() => r()); s.closeAllConnections?.(); });
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** A `dist/` whose host-main.js is a tiny stand-in host: `--launch` re-spawns detached, then it serves the handshake. */
function fakeDist(mode: "serve" | "exit"): string {
  const dist = tmp();
  for (const f of HOST_FILES) {
    fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
    fs.writeFileSync(path.join(dist, f), `// ${mode} ${f}\n`);
  }
  const main = String.raw`
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import net from "node:net";
const env = process.env;
if (process.argv.includes("--launch")) {
  spawn(process.execPath, [process.argv[1]], { detached: true, stdio: "ignore", env }).unref();
  process.exit(0);
}
if (${JSON.stringify(mode)} === "exit") process.exit(0);
const mac = (k, m) => createHmac("sha256", k).update(m).digest("hex");
const server = net.createServer((s) => {
  s.setEncoding("utf8");
  let buf = "", cn = "", proto = 0;
  const hn = randomBytes(16).toString("hex");
  s.on("data", (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const f = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (f.t === "hello") { cn = f.nonce; proto = f.protocol; s.write(JSON.stringify({ t: "challenge", nonce: hn, proof: mac(env.SHIPWRIGHT_PTY_HOST_TOKEN, "host:" + cn) }) + "\n"); }
      else if (f.t === "auth" && f.mac === mac(env.SHIPWRIGHT_PTY_HOST_TOKEN, "client:" + cn + ":" + hn)) {
        s.write(JSON.stringify({ t: "ready", protocol: proto, hostVersion: env.SHIPWRIGHT_PTY_HOST_VERSION, sessions: 0 }) + "\n");
      }
    }
  });
  s.on("error", () => {});
});
server.listen(env.SHIPWRIGHT_PTY_HOST_ENDPOINT);
setTimeout(() => process.exit(0), Number(env.SHIPWRIGHT_PTY_HOST_IDLE_MS) || 3000);
`;
  fs.writeFileSync(path.join(dist, "pty-host", "host-main.js"), main);
  return dist;
}

/** Serve `endpoint` with a scripted peer. */
async function listenAt(endpoint: string, onConn: (s: net.Socket) => void): Promise<void> {
  ensureEndpointDir(endpoint);
  if (process.platform !== "win32") fs.rmSync(endpoint, { force: true });
  const server = net.createServer((s) => { conns.add(s); onConn(s); });
  servers.push(server);
  await new Promise<void>((r) => server.listen(endpoint, r));
}

function secrets(dataDir: string): { token: string; endpoint: string } {
  const token = readOrCreateToken(hostPaths(dataDir).tokenFile);
  return { token, endpoint: hostEndpoint(dataDir, token) };
}

// @covers FR-01.28
describe("connectOrStartHost", () => {
  it("reuses a host that already runs, and logs when it is an older build", async () => {
    const dataDir = tmp();
    fs.mkdirSync(hostPaths(dataDir).root, { recursive: true });
    const { token, endpoint } = secrets(dataDir);
    await listenAt(endpoint, (s) => {
      s.setEncoding("utf8");
      const sp = new LineSplitter();
      const hn = "h".repeat(32);
      let cn = "";
      s.on("data", (c: string) => {
        for (const line of sp.push(c)) {
          const f = tryParse(line) as { t: string; nonce?: string } | undefined;
          if (f?.t === "hello") { cn = String(f.nonce); s.write(encodeFrame({ t: "challenge", nonce: hn, proof: hostProof(token, cn) } as HostFrame)); }
          else if (f?.t === "auth") s.write(encodeFrame({ t: "ready", protocol: HOST_PROTOCOL_VERSION, hostVersion: "older-build", sessions: 3 } as HostFrame));
        }
      });
      s.on("error", () => {});
    });
    const log: string[] = [];
    const handle = await connectOrStartHost({ dataDir, distDir: fakeDist("serve"), log: (m) => log.push(m) });
    expect(handle.isDead()).toBe(false);
    expect(log.join("\n")).toMatch(/3 session\(s\) are alive/);
    expect(log.join("\n")).toMatch(/older-build differs from this build/);
    handle.detach();
  });

  it("refuses a host that answers but is not usable (no fallback guess, the caller goes in-process)", async () => {
    const dataDir = tmp();
    fs.mkdirSync(hostPaths(dataDir).root, { recursive: true });
    await listenAt(secrets(dataDir).endpoint, (s) => {
      s.on("error", () => {});
      s.write(encodeFrame({ t: "error", code: "auth_failed", message: "no" } as HostFrame));
    });
    await expect(connectOrStartHost({ dataDir, distDir: fakeDist("serve") })).rejects.toThrow(/present but unusable/);
  });

  it("starts a host from its own runtime copy when none runs, and connects to it", async () => {
    const dataDir = tmp();
    const log: string[] = [];
    const handle = await connectOrStartHost({
      dataDir, distDir: fakeDist("serve"), idleMs: 2500, startTimeoutMs: 15_000, log: (m) => log.push(m),
    });
    expect(handle.isDead()).toBe(false);
    expect(log.join("\n")).toMatch(/starting host [0-9a-f]{12}/);
    expect(fs.readdirSync(path.join(hostPaths(dataDir).root, "runtime")).length).toBe(1);
    handle.detach();
  }, 30_000);

  it("reports a host that never comes up, so the caller can fall back", async () => {
    const dataDir = tmp();
    await expect(connectOrStartHost({ dataDir, distDir: fakeDist("exit"), startTimeoutMs: 600 })).rejects.toThrow(/did not come up/);
  }, 30_000);

  it("a missing build throws before anything is started", async () => {
    const dataDir = tmp();
    await expect(connectOrStartHost({ dataDir, distDir: path.join(tmp(), "nope") })).rejects.toThrow();
  });
});
