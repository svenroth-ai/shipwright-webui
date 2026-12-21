/*
 * The cross-site write gate (FR-01.31): the decision matrix for the four policy modes, driven through the SAME
 * mount function index.ts calls (mountCrossSiteGates: logger, preflight guard, real cors, gate), with REAL policy
 * objects from resolveTrustedOrigins. A changed order or a removed gate fails a test (E-9).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { Hono } from "hono";

import {
  CROSS_SITE_WRITE_REFUSALS,
  mountCrossSiteGates,
} from "./cross-site-write-gate.js";
import type { TrustedOriginPolicy } from "./resolveTrustedOrigins.js";
import { requestLogger } from "../middleware/logger.js";
import { MODES, UNTRUSTED } from "./cross-site-write-gate.fixtures.js";


function makeApp(policy: TrustedOriginPolicy, viteDev = false) {
  const handler = vi.fn();
  const app = new Hono();
  mountCrossSiteGates(app, policy, { viteDev, requestLogger });
  app.all("/api/thing", (c) => {
    handler();
    return c.json({ ok: true });
  });
  app.post("/api/terminal/:taskId/close", (c) => {
    handler(c.req.param("taskId"));
    return c.body(null, 204);
  });
  app.get("/static/file.txt", (c) => c.text("static"));
  app.post("/static/file.txt", (c) => {
    handler();
    return c.text("posted");
  });
  return { app, handler };
}

async function send(app: Hono, headers: Record<string, string>, init: { method?: string; path?: string; body?: BodyInit } = {}) {
  return app.request(`http://localhost:3847${init.path ?? "/api/thing"}`, {
    method: init.method ?? "POST",
    headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
}

const reasonOf = async (res: Response): Promise<unknown> => ((await res.json()) as { error: string; reason: string }).reason;

afterEach(() => vi.restoreAllMocks());

// @covers FR-01.31
describe("cross-site write gate - the closed vocabulary", () => {
  it("exports exactly the reasons the decision can return", () => {
    expect([...CROSS_SITE_WRITE_REFUSALS].sort()).toEqual(["forwarded_header_requested", "not_same_origin", "origin_missing", "origin_not_own", "origin_untrusted"]);
  });
});

for (const m of MODES) {
  // @covers FR-01.31
  describe(`cross-site write gate - policy mode ${m.mode}`, () => {
    const policy = m.make(false);

    it("is built from the intended mode", () => {
      expect(policy.mode).toBe(m.mode);
    });

    it("AC-3: a request with neither Origin nor Sec-Fetch-Site passes", async () => {
      const { app, handler } = makeApp(policy);
      expect((await send(app, {})).status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    // Title kept from before the read rule (the test id carries the FR-01.31 link): GET and HEAD are not judged by the WRITE
    // rules; a cross-site READ is refused by the read rule, see cross-site-write-gate.reads.test.ts.
    it("E-1: GET, HEAD and the OPTIONS preflight are never refused by the gate, even from an untrusted origin", async () => {
      const { app, handler } = makeApp(policy);
      const h = { origin: UNTRUSTED, "sec-fetch-site": "cross-site" };
      const g = { origin: UNTRUSTED, "sec-fetch-site": "same-origin" };
      expect((await send(app, g, { method: "GET" })).status).toBe(200);
      expect((await send(app, g, { method: "HEAD" })).status).toBe(200);
      const pre = await send(app, { ...h, "access-control-request-method": "POST", "access-control-request-headers": "content-type" }, { method: "OPTIONS" });
      expect(pre.status).toBeLessThan(300);
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it("E-2: Origin null is refused", async () => {
      const { app, handler } = makeApp(policy);
      const res = await send(app, { origin: "null", "sec-fetch-site": "cross-site" });
      expect(res.status).toBe(403);
      expect(await reasonOf(res)).toBe("origin_untrusted");
      expect(handler).not.toHaveBeenCalled();
    });

    it("a Sec-Fetch-Site without an Origin is refused", async () => {
      const { app, handler } = makeApp(policy);
      const res = await send(app, { "sec-fetch-site": "same-origin" });
      expect(res.status).toBe(403);
      expect(await res.clone().json()).toEqual({ error: "cross_site_write_refused", reason: "origin_missing" });
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-5: the three simple-request shapes from an untrusted origin never reach the handler", async () => {
      const { app, handler } = makeApp(policy);
      const h = { origin: UNTRUSTED, "sec-fetch-site": "cross-site" };
      const form = new FormData();
      form.set("file", new Blob(["x"]), "x.png");
      const shapes: Array<[string, Record<string, string>, BodyInit | undefined]> = [
        ["body-less POST", h, undefined],
        ["text/plain POST carrying JSON", { ...h, "content-type": "text/plain" }, JSON.stringify({ column: "done" })],
        ["multipart POST", h, form],
      ];
      for (const [label, headers, body] of shapes) {
        const res = await send(app, headers, body === undefined ? {} : { body });
        expect(res.status, label).toBe(403);
        expect(CROSS_SITE_WRITE_REFUSALS as readonly string[]).toContain(await reasonOf(res));
      }
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-6: a route outside /api/ is untouched", async () => {
      const { app, handler } = makeApp(policy);
      const res = await send(app, { origin: UNTRUSTED, "sec-fetch-site": "cross-site" }, { path: "/static/file.txt" });
      expect(res.status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("the terminal close path shape: an untrusted origin does not reach it, a header-less call does", async () => {
      const { app, handler } = makeApp(policy);
      expect((await send(app, { origin: UNTRUSTED, "sec-fetch-site": "cross-site" }, { path: "/api/terminal/task-1/close" })).status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
      expect((await send(app, {}, { path: "/api/terminal/task-1/close" })).status).toBe(204);
      expect(handler).toHaveBeenCalledWith("task-1");
    });

    it("E-3: a trusted Origin with cross-site, same-site or none is refused", async () => {
      const { app, handler } = makeApp(policy);
      for (const origin of [m.own, m.trustedNotOwn]) {
        if (origin === null) continue;
        for (const site of ["cross-site", "same-site", "none"]) {
          const res = await send(app, { origin, "sec-fetch-site": site });
          expect(res.status, `${origin} ${site}`).toBe(403);
          expect(await reasonOf(res)).toBe("not_same_origin");
        }
      }
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-3: a trusted Origin with same-origin passes", async () => {
      const { app, handler } = makeApp(policy);
      for (const origin of [m.own, m.trustedNotOwn]) {
        if (origin === null) continue;
        expect((await send(app, { origin, "sec-fetch-site": "same-origin" })).status, origin).toBe(200);
      }
      expect(handler).toHaveBeenCalled();
    });

    it("E-4: without Sec-Fetch-Site an own origin passes (also when Host is something else)", async () => {
      if (m.own === null) return;
      const { app, handler } = makeApp(policy);
      expect((await send(app, { origin: m.own, host: "internal:1" })).status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("E-4: without Sec-Fetch-Site a trusted origin that is not own is refused unless its host and port equal Host", async () => {
      if (m.trustedNotOwn === null) return;
      const { app, handler } = makeApp(policy);
      const res = await send(app, { origin: m.trustedNotOwn, host: "localhost:3847" });
      expect(res.status).toBe(403);
      expect(await reasonOf(res)).toBe("origin_not_own");
      expect(handler).not.toHaveBeenCalled();
      const u = new URL(m.trustedNotOwn);
      const proto = u.protocol === "https:" ? "https" : "http"; // scheme-aware since round 4: the browser's scheme must equal the Origin's
      expect((await send(app, { origin: m.trustedNotOwn, host: u.host, "x-forwarded-proto": proto })).status).toBe(200);
    });

    it("E-4: X-Forwarded-Host never counts without viteDev", async () => {
      if (m.trustedNotOwn === null) return;
      const { app, handler } = makeApp(policy, false);
      const u = new URL(m.trustedNotOwn);
      const res = await send(app, { origin: m.trustedNotOwn, host: "localhost:3847", "x-forwarded-host": u.host });
      expect(res.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-4: with viteDev X-Forwarded-Host counts, a different one does not", async () => {
      if (m.trustedNotOwn === null) return;
      const vite = m.make(true);
      const { app } = makeApp(vite, true);
      const u = new URL(m.trustedNotOwn);
      expect((await send(app, { origin: m.trustedNotOwn, host: "localhost:3847", "x-forwarded-host": u.host, "x-forwarded-proto": u.protocol === "https:" ? "https" : "http" })).status).toBe(200);
      expect((await send(app, { origin: m.trustedNotOwn, host: "localhost:3847", "x-forwarded-host": "other.example:1" })).status).toBe(403);
    });

    it("E-4: a malformed Origin is refused", async () => {
      const { app, handler } = makeApp(policy);
      for (const origin of ["not-a-url", ""]) {
        expect((await send(app, { origin, host: "not-a-url" })).status, origin).toBe(403);
      }
      expect(handler).not.toHaveBeenCalled();
    });

    it("every method other than GET, HEAD, OPTIONS is gated: PUT, PATCH, DELETE, custom and odd-cased ones", async () => {
      const { app, handler } = makeApp(policy);
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "PURGE", "Post", "patch", "Purge"]) {
        const res = await send(app, { origin: UNTRUSTED, "sec-fetch-site": "cross-site" }, { method });
        expect(res.status, method).toBe(403);
      }
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-8: a preflight asking for an x-forwarded-* header is refused, any case, and never reaches cors", async () => {
      const { app } = makeApp(policy);
      for (const asked of ["x-forwarded-host", "Content-Type, X-Forwarded-Host", "X-FORWARDED-FOR"]) {
        const res = await send(app, { origin: m.trustedNotOwn ?? m.own ?? UNTRUSTED, "access-control-request-method": "POST", "access-control-request-headers": asked }, { method: "OPTIONS" });
        expect(res.status, asked).toBe(403);
        expect(await reasonOf(res)).toBe("forwarded_header_requested");
        expect(res.headers.get("access-control-allow-origin")).toBeNull();
      }
      const ok = await send(app, { origin: m.own ?? m.trustedNotOwn ?? UNTRUSTED, "access-control-request-method": "POST", "access-control-request-headers": "content-type" }, { method: "OPTIONS" });
      expect(ok.status).toBeLessThan(300);
    });

    it("E-8: a POST with a foreign Origin, no Sec-Fetch-Site and X-Forwarded-Host naming that host is refused", async () => {
      const { app, handler } = makeApp(policy, false);
      const res = await send(app, { origin: UNTRUSTED, "x-forwarded-host": "evil.example", host: "localhost:3847" });
      expect(res.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-9 + rule 5: the refusal is in the request log, and the gate sits after cors", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const { app } = makeApp(policy);
      const trusted = m.trustedNotOwn ?? m.own!;
      const res = await send(app, { origin: trusted, "sec-fetch-site": "cross-site" }, { path: "/api/terminal/t1/close" });
      expect(res.status).toBe(403);
      // cors ran first: where the policy trusts the origin its answer is on the refusal too
      expect(res.headers.get("access-control-allow-origin")).toBe(trusted);
      const lines = log.mock.calls.map((a) => String(a[0]));
      expect(lines.some((l) => l.includes('"path":"/api/terminal/t1/close"') && l.includes('"status":403'))).toBe(true);
    });
  });
}

