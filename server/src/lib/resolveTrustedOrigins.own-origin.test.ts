/*
 * resolveTrustedOrigins.own-origin.test.ts — the exact own-origin subset (isOwnOrigin) the
 * operator-route guard uses without Sec-Fetch-Site (WU 4A3, operator decision 2026-12-02).
 */
import { describe, expect, it, vi } from "vitest";

import { resolveTailscaleDnsName, resolveTrustedOrigins, webuiPorts } from "./resolveTrustedOrigins.js";

// ============================================================================
// WU 4A3, operator decision 2026-12-02: the EXACT own-origin subset used by the
// operator-route guard when a request carries no Sec-Fetch-Site (plain http).
// ============================================================================

const tailnetExec = (dnsName: string | null = "box.tail1234.ts.net.") =>
  vi.fn((cmd: string) => (cmd.includes("status") ? (dnsName === null ? "not json" : JSON.stringify({ Self: { DNSName: dnsName } })) : "100.64.0.1\n"));

describe("resolveTrustedOrigins — isOwnOrigin (exact WebUI origins)", () => {
  // Dev mode: `npm run dev` passes `--vite-dev` (viteDev), Vite serves the client on VITE_PORT.
  const tailscale = resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, tailnetExec(), { viteDev: true });

  // @covers FR-01.71
  it("tailscale profile: this machine's MagicDNS name, Tailscale IP and loopback on the WebUI ports, and the portless https tailnet front", () => {
    for (const origin of [
      "http://box.tail1234.ts.net:5173",
      "http://box.tail1234.ts.net:3847",
      "http://100.64.0.1:5173",
      "http://localhost:3847",
      "https://box.tail1234.ts.net",
    ]) {
      expect(tailscale.isOwnOrigin(origin), origin).toBe(true);
    }
  });

  // @covers FR-01.71
  it("tailscale profile: another port on the same host, another tailnet host and loopback on another port are not own origins (though trusted)", () => {
    for (const origin of [
      "http://box.tail1234.ts.net:8080",
      "http://100.64.0.1:8080",
      "http://localhost:9999",
      "http://other.tail1234.ts.net:5173",
      "https://other.tail1234.ts.net",
      "http://box.tail1234.ts.net", // plain http on :80 is not the WebUI
      "https://box.tail1234.ts.net:5173",
    ]) {
      expect(tailscale.isAllowed(origin), origin).toBe(true);
      expect(tailscale.isOwnOrigin(origin), origin).toBe(false);
    }
  });

  // @covers FR-01.71
  it("an Origin that is not in serialized form never matches (no :443 spelled out, no path, no upper case)", () => {
    expect(tailscale.isOwnOrigin("https://box.tail1234.ts.net:443")).toBe(false);
    expect(tailscale.isOwnOrigin("http://box.tail1234.ts.net:5173/")).toBe(false);
    expect(tailscale.isOwnOrigin("http://BOX.tail1234.ts.net:5173")).toBe(false);
    expect(tailscale.isOwnOrigin("null")).toBe(false);
  });

  // @covers FR-01.71
  it("the ports are PORT and, in dev mode, VITE_PORT from the same env", () => {
    const p = resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale", PORT: "4000", VITE_PORT: "5200" }, tailnetExec(), { viteDev: true });
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:4000")).toBe(true);
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:5200")).toBe(true);
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:5173")).toBe(false);
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:3847")).toBe(false);
  });

  // 3f-bis doubt review (medium): in production Hono serves client/dist on PORT and no Vite runs.
  // @covers FR-01.71
  it("production (no --vite-dev): only PORT is a WebUI port, so another app on the Vite port is not an own origin", () => {
    const p = resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, tailnetExec());
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:3847")).toBe(true);
    expect(p.isOwnOrigin("https://box.tail1234.ts.net")).toBe(true);
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:5173")).toBe(false);
    expect(p.isOwnOrigin("http://100.64.0.1:5173")).toBe(false);
    expect(webuiPorts({ VITE_PORT: "5200" })).toEqual(["3847"]);
    expect(webuiPorts({ VITE_PORT: "5200" }, false)).toEqual(["3847"]);
    // Only the explicit option widens the ports; no env var does.
    expect(resolveTrustedOrigins({ VITE_PORT: "5173" }).isOwnOrigin("http://localhost:5173")).toBe(false);
  });

  // @covers FR-01.71
  it("an invalid PORT or VITE_PORT falls back to its own default instead of being dropped", () => {
    expect(webuiPorts({ PORT: "abc", VITE_PORT: "99999" }, true)).toEqual(["3847", "5173"]);
    expect(webuiPorts({ PORT: "0", VITE_PORT: "5200" }, true)).toEqual(["3847", "5200"]);
    expect(webuiPorts({ PORT: " 4000 " })).toEqual(["4000"]);
    expect(resolveTrustedOrigins({ PORT: "not-a-port" }).isOwnOrigin("http://localhost:3847")).toBe(true);
  });

  // @covers FR-01.71
  it("without a readable MagicDNS name only the IP and loopback forms are own origins (never the *.ts.net wildcard), and the policy carries one boot warning", () => {
    const p = resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, tailnetExec(null), { viteDev: true });
    expect(p.isOwnOrigin("http://100.64.0.1:5173")).toBe(true);
    expect(p.isOwnOrigin("http://box.tail1234.ts.net:5173")).toBe(false);
    expect(p.isOwnOrigin("https://box.tail1234.ts.net")).toBe(false);
    expect(p.warning).toMatch(/MagicDNS name could not be read/);
    expect(tailscale.warning).toBeUndefined();
    expect(resolveTrustedOrigins({}).warning).toBeUndefined();
    expect(resolveTailscaleDnsName(tailnetExec("evil.example."))).toBeNull();
  });

  // @covers FR-01.71
  it("reads the MagicDNS name with `tailscale status --json --peers=false` (this node only)", () => {
    const exec = tailnetExec();
    expect(resolveTailscaleDnsName(exec)).toBe("box.tail1234.ts.net");
    expect(exec).toHaveBeenCalledWith("tailscale status --json --peers=false", expect.objectContaining({ maxBuffer: expect.any(Number) }));
  });

  // @covers FR-01.71
  it("loopback default: loopback hosts on the WebUI ports only", () => {
    const p = resolveTrustedOrigins({}, undefined, { viteDev: true });
    expect(p.isOwnOrigin("http://localhost:5173")).toBe(true);
    expect(p.isOwnOrigin("http://127.0.0.1:3847")).toBe(true);
    expect(p.isOwnOrigin("http://[::1]:5173")).toBe(true);
    expect(p.isOwnOrigin("http://localhost:8080")).toBe(false);
    expect(p.isOwnOrigin("https://localhost:5173")).toBe(false);
    expect(resolveTrustedOrigins({}).isOwnOrigin("http://localhost:5173")).toBe(false);
  });

  // @covers FR-01.71
  it("allowlist: exactly the listed entries; any-origin policies: nothing", () => {
    const list = resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "https://cc.example:8443, http://box.tail1234.ts.net:5173" });
    expect(list.isOwnOrigin("https://cc.example:8443")).toBe(true);
    expect(list.isOwnOrigin("http://box.tail1234.ts.net:5173")).toBe(true);
    expect(list.isOwnOrigin("http://box.tail1234.ts.net:3847")).toBe(false);
    expect(resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }).isOwnOrigin("http://localhost:5173")).toBe(false);
    expect(resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "open" }, tailnetExec()).isOwnOrigin("http://localhost:5173")).toBe(false);
  });
});
