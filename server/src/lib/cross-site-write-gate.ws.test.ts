/* The decision function and the terminal handshake decision of the cross-site gate (FR-01.31, rule 7, AC-5, E-10). */
import { describe, it, expect } from "vitest";

import { createTerminalUpgradeOriginCheck, decideCrossSiteWrite } from "./cross-site-write-gate.js";
import { MODES, UNTRUSTED } from "./cross-site-write-gate.fixtures.js";
import { resolveTrustedOrigins } from "./resolveTrustedOrigins.js";

// @covers FR-01.31
describe("cross-site write gate - decision function", () => {
  const loop = resolveTrustedOrigins({});
  it("passes a safe method and a request without browser headers, refuses a state-changing one with a foreign Origin", () => {
    expect(decideCrossSiteWrite("GET", { origin: UNTRUSTED }, loop, false)).toBeUndefined();
    expect(decideCrossSiteWrite("POST", {}, loop, false)).toBeUndefined();
    expect(decideCrossSiteWrite("POST", { origin: UNTRUSTED }, loop, false)).toBe("origin_untrusted");
  });
  it("any mode, plain http: the Origin must equal Host (hostname and port, case-insensitive)", () => {
    const any = resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" });
    expect(decideCrossSiteWrite("POST", { origin: "http://phone.local:3847", host: "PHONE.local:3847" }, any, false)).toBeUndefined();
    expect(decideCrossSiteWrite("POST", { origin: "http://192.168.1.5:3847", host: "192.168.1.5:5173" }, any, false)).toBe("origin_not_own");
    expect(decideCrossSiteWrite("POST", { origin: "http://192.168.1.5:3847" }, any, false)).toBe("origin_not_own");
    expect(decideCrossSiteWrite("POST", { origin: "not-a-url", host: "not-a-url" }, any, false)).toBe("origin_not_own");
  });
});

// @covers FR-01.31
describe("terminal WebSocket handshake decision (rule 7, AC-5, E-10)", () => {
  const ctx = (h: Record<string, string>) => ({ req: { header: (n: string) => h[n.toLowerCase()] } }) as never;
  for (const m of MODES) {
    it(`${m.mode}: own page connects, another trusted page, an untrusted page and a missing Origin do not`, () => {
      const check = createTerminalUpgradeOriginCheck(m.make(false), false);
      if (m.own !== null) {
        expect(check(m.own, ctx({ origin: m.own, "sec-fetch-site": "same-origin" }))).toBe(true);
        expect(check(m.own, ctx({ origin: m.own }))).toBe(true);
        expect(check(m.own, ctx({ origin: m.own, "sec-fetch-site": "cross-site" }))).toBe(false);
      }
      if (m.trustedNotOwn !== null) {
        expect(check(m.trustedNotOwn, ctx({ origin: m.trustedNotOwn, "sec-fetch-site": "cross-site", host: "localhost:3847" }))).toBe(false);
        expect(check(m.trustedNotOwn, ctx({ origin: m.trustedNotOwn, host: "localhost:3847" }))).toBe(false);
        expect(check(m.trustedNotOwn, ctx({ origin: m.trustedNotOwn, "sec-fetch-site": "same-origin" }))).toBe(true);
      }
      if (m.mode !== "any") expect(check(UNTRUSTED, ctx({ origin: UNTRUSTED, "sec-fetch-site": "same-origin" }))).toBe(false);
      expect(check(UNTRUSTED, ctx({ origin: UNTRUSTED, "sec-fetch-site": "cross-site" }))).toBe(false);
      expect(check(null, ctx({}))).toBe(false);
      expect(check(null, ctx({ "sec-fetch-site": "same-origin" }))).toBe(false);
    });
  }
  it("X-Forwarded-Host counts for the handshake only with viteDev", () => {
    const policy = MODES[0]!.make(true);
    const h = { origin: "http://localhost:9999", host: "localhost:3847", "x-forwarded-host": "localhost:9999" };
    expect(createTerminalUpgradeOriginCheck(policy, false)("http://localhost:9999", ctx(h))).toBe(false);
    expect(createTerminalUpgradeOriginCheck(policy, true)("http://localhost:9999", ctx(h))).toBe(true);
  });
});
