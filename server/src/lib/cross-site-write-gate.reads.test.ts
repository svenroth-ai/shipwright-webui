/*
 * The cross-site READ rule of the gate (FR-01.31, iterate-2026-12-21-side-effect-get-same-site): a GET or HEAD on
 * /api/* from a page that is not the WebUI's own is refused before any handler, because several GET handlers start
 * programs or write state. Driven through the same mount function index.ts calls.
 */
import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";

import { READ_EXEMPT_ROUTES, decideCrossSiteRead, isReadExemptPath, mountCrossSiteGates } from "./cross-site-write-gate.js";
import { requestLogger } from "../middleware/logger.js";
import { MODES } from "./cross-site-write-gate.fixtures.js";

function makeApp(mode = MODES[0]!) {
  const handler = vi.fn();
  const app = new Hono();
  mountCrossSiteGates(app, mode.make(false), { viteDev: false, requestLogger });
  app.all("/api/thing", (c) => {
    handler();
    return c.json({ ok: true });
  });
  app.get("/api/campaigns/:projectId/:slug/readiness", (c) => {
    handler("readiness");
    return c.json({ ok: true });
  });
  app.get("/api/external/pr-status", (c) => {
    handler("pr-status");
    return c.json({ ok: true });
  });
  app.get("/api/external/projects/:projectId/designs/:rest{.+}", (c) => {
    handler("designs");
    return c.text("design");
  });
  app.get("/index.html", (c) => c.text("page"));
  return { app, handler };
}

const get = (app: Hono, headers: Record<string, string>, path = "/api/thing", method = "GET") =>
  app.request(`http://localhost:3847${path}`, { method, headers });

// @covers FR-01.31
describe("cross-site read rule - decision", () => {
  it("refuses cross-site and same-site, and any unknown value", () => {
    expect(decideCrossSiteRead("GET", "cross-site")).toBe(true);
    expect(decideCrossSiteRead("HEAD", "same-site")).toBe(true);
    expect(decideCrossSiteRead("GET", "bogus")).toBe(true);
  });
  it("passes same-origin, none, absent and empty", () => {
    for (const v of ["same-origin", "none", undefined, ""]) expect(decideCrossSiteRead("GET", v)).toBe(false);
  });
  it("E-4: compares exactly like the write gate, so another letter case or padding is unknown and refused", () => {
    expect(decideCrossSiteRead("GET", " Cross-Site ")).toBe(true);
    expect(decideCrossSiteRead("GET", "SAME-ORIGIN")).toBe(true);
    expect(decideCrossSiteRead("GET", " same-origin ")).toBe(true);
  });
  it("only decides GET and HEAD", () => {
    expect(decideCrossSiteRead("OPTIONS", "cross-site")).toBe(false);
    expect(decideCrossSiteRead("POST", "cross-site")).toBe(false);
  });
});

for (const m of MODES) {
  // @covers FR-01.31
  describe(`cross-site read rule - mounted, policy mode ${m.mode}`, () => {
    it("E-1/AC-1: cross-site GET and HEAD are refused with 403 and the handler is not called", async () => {
      const { app, handler } = makeApp(m);
      for (const method of ["GET", "HEAD"]) {
        const res = await get(app, { "sec-fetch-site": "cross-site" }, "/api/thing", method);
        expect(res.status).toBe(403);
        if (method === "GET") expect(await res.json()).toEqual({ error: "cross_site_read_refused" });
      }
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-2: same-site GET is refused, also with a trusted Origin", async () => {
      const { app, handler } = makeApp(m);
      expect((await get(app, { "sec-fetch-site": "same-site" })).status).toBe(403);
      expect((await get(app, { "sec-fetch-site": "same-site", origin: m.own ?? "http://localhost:3847" })).status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it("E-3/AC-2: same-origin, none and absent header pass", async () => {
      const { app, handler } = makeApp(m);
      expect((await get(app, { "sec-fetch-site": "same-origin" })).status).toBe(200);
      expect((await get(app, { "sec-fetch-site": "none" })).status).toBe(200);
      expect((await get(app, {})).status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(3);
    });

    it("E-4: an unknown value is refused, an empty value counts as absent", async () => {
      const { app } = makeApp(m);
      expect((await get(app, { "sec-fetch-site": "weird" })).status).toBe(403);
      expect((await get(app, { "sec-fetch-site": "" })).status).toBe(200);
    });

    it("E-5: OPTIONS preflight and a same-origin write behave as before", async () => {
      const { app, handler } = makeApp(m);
      const pre = await get(app, { origin: "http://evil.example", "sec-fetch-site": "cross-site", "access-control-request-method": "GET" }, "/api/thing", "OPTIONS");
      expect(pre.status).toBeLessThan(300);
      const own = m.own ?? "http://localhost:3847";
      const w = await app.request("http://localhost:3847/api/thing", { method: "POST", headers: { origin: own, "sec-fetch-site": "same-origin" } });
      expect(w.status).toBe(200);
      const x = await app.request("http://localhost:3847/api/thing", { method: "POST", headers: { origin: own, "sec-fetch-site": "cross-site" } });
      expect(x.status).toBe(403);
      expect(((await x.json()) as { error: string }).error).toBe("cross_site_write_refused");
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("E-6: a non-API path with cross-site still opens", async () => {
      const { app } = makeApp(m);
      expect((await get(app, { "sec-fetch-site": "cross-site" }, "/index.html")).status).toBe(200);
    });

    it("E-7: side-effect routes answer 403 to a cross-site GET without running", async () => {
      const { app, handler } = makeApp(m);
      expect((await get(app, { "sec-fetch-site": "cross-site" }, "/api/campaigns/p/s/readiness")).status).toBe(403);
      expect((await get(app, { "sec-fetch-site": "cross-site" }, "/api/external/pr-status?url=x")).status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
      expect((await get(app, { "sec-fetch-site": "same-origin" }, "/api/external/pr-status?url=x")).status).toBe(200);
    });
  });
}

const DESIGN = "/api/external/projects/p1/designs";

// @covers FR-01.31
describe("cross-site read rule - the closed exemption for the design viewer (E-9, E-11)", () => {
  it("E-11: the exempt list names exactly one route and fails when it grows", () => {
    expect([...READ_EXEMPT_ROUTES]).toEqual(["/api/external/projects/:projectId/designs/*"]);
    // The gate derives its matchers from this list, so a path outside every listed route can never be exempt.
    for (const p of ["/api/readiness", "/api/external/inbox", "/api/external/projects/p1/file/x.css", "/api/external/tasks/t1/designs/x.css"]) expect(isReadExemptPath(p)).toBe(false);
    expect(isReadExemptPath("/api/external/projects/p1/designs/a/b.css")).toBe(true);
  });

  it("E-9: a cross-site GET and HEAD of a designs file pass, whatever Sec-Fetch-Site says", async () => {
    const { app, handler } = makeApp();
    for (const site of ["cross-site", "same-site", "weird"]) {
      for (const method of ["GET", "HEAD"]) {
        expect((await get(app, { "sec-fetch-site": site }, `${DESIGN}/screens/01%20dash.html`, method)).status).toBe(200);
      }
    }
    expect(handler).toHaveBeenCalledTimes(6);
  });

  it("E-9: look-alike paths get no exemption", async () => {
    const { app } = makeApp();
    const lookalikes = [
      "/api/external/projects/p1/designs",
      "/api/external/projects/p1/designs/",
      "/api/external/projects/p1/designsX/y",
      "/api/external/projects/p1/y/designs/z",
      "/api/external/projects/a/b/designs/z",
      "/api/external/designs/p1/designs/z",
      "/x/api/external/projects/p1/designs/z",
      `${DESIGN}//z`,
      `${DESIGN}/../tasks`,
      `${DESIGN}/a/../../x`,
      `${DESIGN}/a/./b`,
      `${DESIGN}/%2e%2e/x`,
      `${DESIGN}/a%2Fb`,
      `${DESIGN}/a%5Cb`,
    ];
    for (const path of lookalikes) {
      expect(isReadExemptPath(path), path).toBe(false);
      expect(decideCrossSiteRead("GET", "cross-site", path), path).toBe(true);
    }
    expect((await get(app, { "sec-fetch-site": "cross-site" }, "/api/external/projects/p1/designs")).status).toBe(403);
  });

  it("the exemption does not widen writes or other methods", async () => {
    const { app } = makeApp();
    const w = await app.request(`http://localhost:3847${DESIGN}/x.html`, { method: "POST", headers: { origin: "http://evil.example", "sec-fetch-site": "cross-site" } });
    expect(w.status).toBe(403);
  });
});
