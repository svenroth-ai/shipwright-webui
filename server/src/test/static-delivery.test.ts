import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Hono } from "hono";
import { cors } from "hono/cors";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  cachePolicyFor,
  createStaticDelivery,
  IMMUTABLE_CACHE,
} from "../core/static-delivery.js";

const JS = "export const answer = 42;\n".repeat(200);
const HTML = '<!doctype html><html><body><div id="root"></div></body></html>\n'.repeat(20);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>\n'.repeat(30);

let dir: string;
let app: Hono;

function write(rel: string, data: string | Buffer) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
}
function withSiblings(rel: string, text: string) {
  write(rel, text);
  write(rel + ".br", zlib.brotliCompressSync(Buffer.from(text)));
  write(rel + ".gz", zlib.gzipSync(Buffer.from(text)));
}
function decode(res: Response, buf: Buffer): string {
  const enc = res.headers.get("content-encoding");
  if (enc === "br") return zlib.brotliDecompressSync(buf).toString();
  if (enc === "gzip") return zlib.gunzipSync(buf).toString();
  return buf.toString();
}
async function get(url: string, ae?: string, extra: Record<string, string> = {}) {
  const res = await app.request(url, {
    headers: { ...(ae !== undefined ? { "Accept-Encoding": ae } : {}), ...extra },
  });
  return { res, buf: Buffer.from(await res.arrayBuffer()) };
}
function varyTokens(res: Response): string[] {
  return (res.headers.get("vary") ?? "")
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "static-delivery-"));
  withSiblings("assets/index-abc123.js", JS);
  withSiblings("assets/index-abc123.css", "body{color:red}\n".repeat(200));
  withSiblings("assets/logo-abc123.svg", SVG);
  withSiblings("index.html", HTML);
  write("manifest.json", "{}");
  write("backdrops/photo.jpg", Buffer.from([1, 2, 3]));
  write("fonts/face.woff2", Buffer.from([1, 2, 3]));
  write("logo.svg", "<svg/>");
  write("notes.txt", "x");
  write("app.webmanifest", "{}");
  write("legacy.js", "x");
  write(".delivery.json", "{}");
  write("assets/.hidden", "secret");
  write("favicon-32.png", Buffer.from([1, 2, 3]));
  const delivery = createStaticDelivery(dir);
  app = new Hono();
  app.use("*", cors({ origin: (o) => o ?? null }));
  app.use("/*", delivery.files);
  app.get("*", delivery.fallback);
  app.notFound((c) => c.json({ error: "Not found" }, 404));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("static delivery", () => {
  // @covers FR-01.38
  it.each([
    ["br", "br"],
    ["gzip", "gzip"],
    ["identity", null],
  ])("AC1: Accept-Encoding %s -> Content-Encoding %s, body decodes to the file", async (ae, expected) => {
    for (const origin of [undefined, "http://localhost:5173"]) {
      const { res, buf } = await get("/assets/index-abc123.js", ae, origin ? { Origin: origin } : {});
      expect(res.status).toBe(200);
      expect(res.headers.get("content-encoding")).toBe(expected);
      const tokens = varyTokens(res);
      expect(tokens.filter((t) => t === "accept-encoding")).toHaveLength(1);
      expect(decode(res, buf)).toBe(JS);
    }
  });

  // @covers FR-01.38
  it("AC1: stylesheet is served compressed too", async () => {
    const { res, buf } = await get("/assets/index-abc123.css", "br, gzip");
    expect(res.headers.get("content-encoding")).toBe("br");
    expect(decode(res, buf)).toContain("color:red");
  });

  // @covers FR-01.38
  it("AC1: a built svg is served compressed", async () => {
    const { res, buf } = await get("/assets/logo-abc123.svg", "br");
    expect(res.headers.get("content-encoding")).toBe("br");
    expect(decode(res, buf)).toBe(SVG);
  });

  // @covers FR-01.38
  it("AC2: files under /assets carry the year-long immutable policy", async () => {
    for (const ae of ["br", "gzip", "identity"]) {
      const { res } = await get("/assets/index-abc123.js", ae);
      expect(res.headers.get("cache-control")).toBe(IMMUTABLE_CACHE);
    }
  });

  // @covers FR-01.38
  it("AC2: the policy is decided on the URL, not on a Windows file path", () => {
    expect(cachePolicyFor("/assets/index-abc123.js")).toBe(IMMUTABLE_CACHE);
    expect(cachePolicyFor("C:\\app\\client\\dist\\assets\\index-abc123.js")).toBe("no-cache");
    expect(cachePolicyFor("/manifest.json")).toBe("no-cache");
    expect(cachePolicyFor("/favicon-32.png")).toBe("public, max-age=86400");
    expect(cachePolicyFor("/backdrops/photo.JPG")).toBe("public, max-age=86400");
    for (const u of ["/legacy.js", "/notes.txt", "/app.webmanifest", "/data.json", "/triage"]) expect(cachePolicyFor(u), u).toBe("no-cache");
    expect(cachePolicyFor("/")).toBe("no-cache");
    expect(cachePolicyFor("/api/assets/x")).toBe("no-cache");
  });

  // @covers FR-01.38
  it.each(["/", "/index.html", "/triage", "/settings", "/tasks/abc"])(
    "AC3: shell at %s is no-cache in every encoding",
    async (url) => {
      for (const [ae, expected] of [["br", "br"], ["gzip", "gzip"], ["identity", null]] as const) {
        const { res, buf } = await get(url, ae);
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-cache");
        expect(res.headers.get("content-encoding")).toBe(expected);
        expect(res.headers.get("content-type")?.toLowerCase()).toContain("text/html");
        expect(varyTokens(res).filter((t) => t === "accept-encoding")).toHaveLength(1);
        expect(decode(res, buf)).toBe(HTML);
      }
    },
  );

  // @covers FR-01.38
  it("AC3: images and fonts outside /assets are cached one day, everything else outside /assets is no-cache, nothing is immutable", async () => {
    const oneDay = ["/favicon-32.png", "/backdrops/photo.jpg", "/fonts/face.woff2", "/logo.svg"];
    const revalidate = ["/manifest.json", "/legacy.js", "/notes.txt", "/app.webmanifest"];
    for (const url of [...oneDay, ...revalidate]) {
      const { res } = await get(url, "identity");
      expect(res.status, url).toBe(200);
      expect(res.headers.get("cache-control") ?? "", url).not.toContain("immutable");
      expect(res.headers.get("cache-control"), url).toBe(oneDay.includes(url) ? "public, max-age=86400" : "no-cache");
    }
  });

  // @covers FR-01.38
  it("HEAD / answers 200 text/html with no-cache (the stale-tab probe relies on it)", async () => {
    const res = await app.request("/", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")?.toLowerCase()).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-cache");
  });

  // @covers FR-01.38
  it.each(["/assets/does-not-exist.js", "/Assets/does-not-exist.js", "/assets/", "/%61ssets/does-not-exist.js"])(
    "AC4: %s is a 404, not the shell",
    async (url) => {
      const { res, buf } = await get(url, "br");
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(buf.toString()).not.toContain('id="root"');
    },
  );

  // @covers FR-01.38
  it.each(["/.delivery.json", "/assets/.hidden", "/assets/.x", "/.well-known/x", "/index.html.br", "/index.html.gz", "/assets/index-abc123.js.gz", "/assets/index-abc123.js.br"])(
    "%s is never served: JSON 404, not the file and not the shell",
    async (url) => {
      for (const ae of ["br", "identity"]) {
        const { res, buf } = await get(url, ae);
        expect(res.status).toBe(404);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(res.headers.get("content-type")).toContain("application/json");
        expect(buf.toString()).not.toContain('id="root"');
        expect(buf.toString()).not.toContain("secret");
      }
    },
  );

  // @covers FR-01.38
  it("Vary carries Accept-Encoding exactly once on the shell with an Origin header", async () => {
    const { res } = await get("/triage", "br", { Origin: "http://localhost:5173" });
    expect(varyTokens(res).filter((t) => t === "accept-encoding")).toHaveLength(1);
    expect(varyTokens(res)).toContain("origin");
  });

  // @covers FR-01.38
  it("/api paths still fall through to the app 404", async () => {
    const { res } = await get("/api/nope", "br");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });
});
