import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_CSP, DESIGN_PAGE_CSP } from "./app-csp.js";
import { createStaticDelivery } from "./static-delivery.js";

const directives = (policy: string) =>
  new Map(policy.split("; ").map((d) => [d.split(" ")[0]!, d.split(" ").slice(1)]));

/** Every source that names a host, per directive. */
const hosts = (policy: string) =>
  [...directives(policy)].flatMap(([name, sources]) =>
    name === "sandbox" ? [] : sources.filter((s) => !s.startsWith("'") && !s.endsWith(":")).map((s) => `${name} ${s}`),
  );

const FONT_HOSTS = ["style-src https://fonts.googleapis.com", "font-src https://fonts.gstatic.com"];

describe("content security policy of the served pages", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "app-csp-"));
    writeFileSync(path.join(root, "index.html"), "<!doctype html><html></html>");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("the app page carries the policy on every way it is served", async () => {
    const delivery = createStaticDelivery(root);
    const app = new Hono();
    app.use("/*", delivery.files);
    app.get("*", delivery.fallback);
    for (const url of ["/", "/index.html", "/inbox", "/preview?projectId=x&path=a.html"]) {
      for (const method of ["GET", "HEAD"]) {
        const res = await app.request(url, { method });
        expect(res.headers.get("content-security-policy"), `${method} ${url}`).toBe(APP_CSP);
        expect(res.headers.get("x-dns-prefetch-control"), `${method} ${url}`).toBe("off");
      }
    }
  });

  it("no other spelling of the index file is an unprotected page", async () => {
    const delivery = createStaticDelivery(root);
    const app = new Hono();
    app.use("/*", delivery.files);
    app.get("*", delivery.fallback);
    for (const url of ["/INDEX.HTML", "/Index.html", "/%49NDEX.HTML", "//index.html", "/index.html.", "/index.html%20"]) {
      const res = await app.request(url);
      expect(res.headers.get("content-security-policy"), url).toBe(APP_CSP);
      expect(res.headers.get("x-dns-prefetch-control"), url).toBe("off");
    }
  });

  it("the app page may not rebase, post or be framed from elsewhere", () => {
    const d = directives(APP_CSP);
    for (const name of ["base-uri", "form-action", "frame-ancestors"]) expect(d.get(name), name).toEqual(["'self'"]);
  });

  it("names no foreign host but the two Google Fonts hosts", () => {
    for (const policy of [APP_CSP, DESIGN_PAGE_CSP]) {
      expect(hosts(policy)).toEqual(FONT_HOSTS);
      const d = directives(policy);
      expect(d.get("default-src")).toEqual(["'self'"]);
      expect(d.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
      expect(d.get("frame-src")).toEqual(["'self'"]);
      expect(d.get("object-src")).toEqual(["'none'"]);
    }
  });

  it("a mockup page stays sandboxed and may not connect anywhere", () => {
    expect(DESIGN_PAGE_CSP.startsWith("sandbox allow-scripts allow-modals; ")).toBe(true);
    expect(DESIGN_PAGE_CSP).not.toContain("allow-same-origin");
    expect(directives(DESIGN_PAGE_CSP).get("connect-src")).toEqual(["'none'"]);
  });
});
