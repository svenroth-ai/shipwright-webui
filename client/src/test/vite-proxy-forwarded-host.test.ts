/*
 * FR-01.31: the '/api' dev proxy in vite.config.ts sets x-forwarded-host to the browser-facing host (the request's
 * own Host) on BOTH plain requests and WebSocket upgrades, always overwriting a client-supplied value (http-proxy's
 * own xfwd does neither for upgrades, and keeps a client's value). The server reads that header under --vite-dev to
 * tell the WebUI's own page from another page; if either overwrite goes, the own terminal breaks.
 *
 * A text fence (class-fence style): the config cannot be imported under this suite's DOM setup (it imports vite
 * itself), so the two handlers are pinned by their source. The real proxy is proven by the probe in the iterate report.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const source = fs.readFileSync(path.resolve(__dirname, "../../vite.config.ts"), "utf8");
const SET = String.raw`\.setHeader\(\s*'x-forwarded-host'\s*,\s*req\.headers\.host\s*\?\?\s*''\s*\)`;

// @covers FR-01.31
describe("vite /api proxy: x-forwarded-host", () => {
  it("is set from the request's own Host on a plain request (proxyReq), unconditionally", () => {
    expect(source).toMatch(new RegExp(String.raw`proxy\.on\(\s*'proxyReq'\s*,\s*\(\s*proxyReq\s*,\s*req\s*\)\s*=>\s*proxyReq${SET}`));
  });

  it("is set from the request's own Host on a WebSocket upgrade (proxyReqWs), unconditionally", () => {
    expect(source).toMatch(new RegExp(String.raw`proxy\.on\(\s*'proxyReqWs'\s*,\s*\(\s*proxyReq\s*,\s*req\s*,\s*socket\s*\)\s*=>\s*\{\s*proxyReq${SET}`));
  });

  it("does not read a client-supplied x-forwarded-host anywhere in the config", () => {
    expect(source.replace(/\/\/.*$/gm, "")).not.toMatch(/headers\[['"]x-forwarded-host['"]\]|headers\.x-forwarded-host/);
  });
});
