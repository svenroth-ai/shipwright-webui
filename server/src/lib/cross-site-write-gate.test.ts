/*
 * The cross-site write gate (FR-01.31): the decision matrix for the four policy modes, on a small Hono app with the
 * REAL cors middleware (as in index.ts) mounted before the gate and REAL policy objects from resolveTrustedOrigins.
 */
import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";
import { cors } from "hono/cors";

import {
  CROSS_SITE_WRITE_REFUSALS,
  createCrossSiteWriteGate,
  decideCrossSiteWrite
} from "./cross-site-write-gate.js";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

const tailscaleExec = () => vi.fn(() => "100.64.0.1\n");

const POLICIES: Record<string, TrustedOriginPolicy> = {
  loopback: resolveTrustedOrigins({}),
  allowlist: resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "https://ui.example:8443" }),
  "profile-tailscale": resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, tailscaleExec()),
  any: resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }),
};

/** The same wiring as server/src/index.ts: cors first, then the gate, then routes (registered AFTER the gate). */
function makeApp(policy: TrustedOriginPolicy) {
  const handler = vi.fn();
  const app = new Hono();
  app.use("*", cors({ origin: (origin) => (origin && policy.isAllowed(origin) ? origin : null) }));
  app.use("/api/*", createCrossSiteWriteGate(policy));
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

const TRUSTED: Record<string, string> = {
  loopback: "http://localhost:5173",
  allowlist: "https://ui.example:8443",
  "profile-tailscale": "http://100.64.0.1:5173",
  any: "http://anything.example:5173",
};
const UNTRUSTED = "http://evil.example";

async function send(
  app: Hono,
  headers: Record<string, string>,
  init: { method?: string; path?: string; body?: BodyInit } = {},
) {
  return app.request(`http://localhost:3847${init.path ?? "/api/thing"}`, {
    method: init.method ?? "POST",
    headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
}

async function reasonOf(res: Response): Promise<unknown> {
  return ((await res.json()) as { error: string; reason: string }).reason;
}

// @covers FR-01.31
describe("cross-site write gate - the closed vocabulary", () => {
  it("exports exactly the reasons the decision can return", () => {
    expect([...CROSS_SITE_WRITE_REFUSALS].sort()).toEqual(["not_same_origin", "origin_host_mismatch", "origin_missing", "origin_untrusted"]);
  });
});

for (const [mode, policy] of Object.entries(POLICIES)) {
  // @covers FR-01.31
  describe(`cross-site write gate - policy mode ${mode}`, () => {
    it("is built from the intended mode", () => {
      expect(policy.mode).toBe(mode);
    });

    it("AC-3: a request with neither Origin nor Sec-Fetch-Site passes", async () => {
      const { app, handler } = makeApp(policy);
      const res = await send(app, {});
      expect(res.status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("E-1: GET, HEAD and the OPTIONS preflight are never refused, even from an untrusted origin", async () => {
      const { app, handler } = makeApp(policy);
      const h = { origin: UNTRUSTED, "sec-fetch-site": "cross-site" };
      expect((await send(app, h, { method: "GET" })).status).toBe(200);
      expect((await send(app, h, { method: "HEAD" })).status).toBe(200);
      const pre = await send(app, { ...h, "access-control-request-method": "POST" }, { method: "OPTIONS" });
      expect(pre.status).toBeLessThan(300);
      expect(handler).toHaveBeenCalledTimes(2); // GET + HEAD reached the route; the preflight was answered by cors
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
      const blocked = await send(app, { origin: UNTRUSTED, "sec-fetch-site": "cross-site" }, { path: "/api/terminal/task-1/close" });
      expect(blocked.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
      const own = await send(app, {}, { path: "/api/terminal/task-1/close" });
      expect(own.status).toBe(204);
      expect(handler).toHaveBeenCalledWith("task-1");
    });

    it("E-7: the gate runs after cors (a refusal of a trusted-but-cross-site origin still carries the CORS answer where cors allows it)", async () => {
      const { app } = makeApp(policy);
      const res = await send(app, { origin: TRUSTED[mode]!, "sec-fetch-site": "cross-site" });
      if (mode === "any") {
        expect(res.status).toBe(403);
        expect(res.headers.get("access-control-allow-origin")).toBe(TRUSTED[mode]);
      } else {
        expect(res.status).toBe(200);
      }
    });
  });
}

// @covers FR-01.31
describe("cross-site write gate - trusted origins (modes other than any)", () => {
  for (const mode of ["loopback", "allowlist", "profile-tailscale"]) {
    it(`${mode}: a trusted Origin passes with same-origin, same-site, cross-site (E-3) and no Sec-Fetch-Site`, async () => {
      const { app, handler } = makeApp(POLICIES[mode]!);
      for (const site of ["same-origin", "same-site", "cross-site", undefined]) {
        const headers: Record<string, string> = { origin: TRUSTED[mode]! };
        if (site) headers["sec-fetch-site"] = site;
        expect((await send(app, headers)).status, `${mode} ${site}`).toBe(200);
      }
      expect(handler).toHaveBeenCalledTimes(4);
    });

    it(`${mode}: an untrusted Origin is refused whatever Sec-Fetch-Site says`, async () => {
      const { app, handler } = makeApp(POLICIES[mode]!);
      for (const site of ["same-origin", "cross-site", undefined]) {
        const headers: Record<string, string> = { origin: UNTRUSTED };
        if (site) headers["sec-fetch-site"] = site;
        const res = await send(app, headers);
        expect(res.status).toBe(403);
        expect(await reasonOf(res)).toBe("origin_untrusted");
      }
      expect(handler).not.toHaveBeenCalled();
    });
  }
});

// @covers FR-01.31
describe("cross-site write gate - policy mode any (AC-4)", () => {
  const policy = POLICIES.any!;

  it("E-3: Sec-Fetch-Site cross-site and same-site are refused, same-origin passes", async () => {
    const { app, handler } = makeApp(policy);
    for (const site of ["cross-site", "same-site", "none"]) {
      const res = await send(app, { origin: "http://localhost:3847", "sec-fetch-site": site, host: "localhost:3847" });
      expect(res.status, site).toBe(403);
      expect(await reasonOf(res)).toBe("not_same_origin");
    }
    expect((await send(app, { origin: "http://localhost:3847", "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("E-4: without Sec-Fetch-Site the Origin host and port must equal Host", () => {
    const decide = (origin: string, host?: string, forwardedHost?: string) =>
      decideCrossSiteWrite("POST", { origin, host, forwardedHost }, policy);
    expect(decide("http://192.168.1.5:3847", "192.168.1.5:3847")).toBeUndefined();
    expect(decide("http://phone.local:3847", "PHONE.local:3847")).toBeUndefined();
    expect(decide("http://192.168.1.5:3847", "192.168.1.9:3847")).toBe("origin_host_mismatch");
    expect(decide("http://192.168.1.5:3847", "192.168.1.5:5173")).toBe("origin_host_mismatch");
    expect(decide("http://192.168.1.5:3847", undefined)).toBe("origin_host_mismatch");
    expect(decide("http://evil.example", "192.168.1.5:3847")).toBe("origin_host_mismatch");
  });

  it("E-4: a malformed Origin is refused", () => {
    expect(decideCrossSiteWrite("POST", { origin: "not-a-url", host: "not-a-url" }, policy)).toBe("origin_host_mismatch"); // any accepts the non-empty value, the host check refuses it
    expect(decideCrossSiteWrite("POST", { origin: "", host: "localhost:3847" }, policy)).toBe("origin_untrusted");
  });

  it("the Vite dev proxy rewrites Host; the original arrives in X-Forwarded-Host and counts", () => {
    expect(decideCrossSiteWrite("POST", { origin: "http://192.168.1.5:5173", host: "localhost:3847", forwardedHost: "192.168.1.5:5173" }, policy)).toBeUndefined();
    expect(decideCrossSiteWrite("POST", { origin: "http://evil.example", host: "localhost:3847", forwardedHost: "192.168.1.5:5173" }, policy)).toBe("origin_host_mismatch");
  });

  it("a plain-http own page over the real middleware passes, a foreign page is refused", async () => {
    const { app, handler } = makeApp(policy);
    expect((await send(app, { origin: "http://192.168.1.5:3847", host: "192.168.1.5:3847" })).status).toBe(200);
    expect((await send(app, { origin: UNTRUSTED, host: "192.168.1.5:3847" })).status).toBe(403);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

// @covers FR-01.31
describe("cross-site write gate - methods", () => {
  it("every state-changing method is gated", async () => {
    const { app, handler } = makeApp(POLICIES.loopback!);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect((await send(app, { origin: UNTRUSTED, "sec-fetch-site": "cross-site" }, { method })).status, method).toBe(403);
    }
    expect(handler).not.toHaveBeenCalled();
  });
});
