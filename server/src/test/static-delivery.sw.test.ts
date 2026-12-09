import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Hono } from "hono";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { cachePolicyFor, createStaticDelivery } from "../core/static-delivery.js";
import { isServiceWorkerKilled, KILL_WORKER_SOURCE } from "../core/sw-kill.js";

const WORKER = "self.addEventListener('fetch', () => {}); // the build's worker\n";
let dir: string;
let killed = false;
let app: Hono;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "static-sw-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><div id=root></div>");
  fs.writeFileSync(path.join(dir, "sw.js"), WORKER);
  fs.writeFileSync(path.join(dir, "manifest.json"), "{}");
  const delivery = createStaticDelivery(dir, () => killed);
  app = new Hono();
  app.use("/*", delivery.files);
  app.get("*", delivery.fallback);
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("service worker delivery", () => {
  // @covers FR-01.38
  it("the worker script and the manifest are always revalidated", async () => {
    expect(cachePolicyFor("/sw.js")).toBe("no-cache");
    expect(cachePolicyFor("/manifest.json")).toBe("no-cache");
    for (const url of ["/sw.js", "/manifest.json"]) {
      const res = await app.request(url);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-cache");
    }
    expect(await (await app.request("/sw.js")).text()).toBe(WORKER);
  });

  // @covers FR-01.38
  it("with the kill switch set, /sw.js is the self-removing worker, uncached", async () => {
    killed = true;
    try {
      const res = await app.request("/sw.js");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/javascript/);
      expect(res.headers.get("cache-control")).toBe("no-cache");
      expect(await res.text()).toBe(KILL_WORKER_SOURCE);
      const head = await app.request("/sw.js", { method: "HEAD" });
      expect(head.status).toBe(200);
    } finally {
      killed = false;
    }
    expect(await (await app.request("/sw.js")).text()).toBe(WORKER);
  });

  // @covers FR-01.38
  it("the switch is read from SHIPWRIGHT_SW_KILL", () => {
    expect(isServiceWorkerKilled({ SHIPWRIGHT_SW_KILL: "1" })).toBe(true);
    expect(isServiceWorkerKilled({ SHIPWRIGHT_SW_KILL: "true" })).toBe(true);
    expect(isServiceWorkerKilled({ SHIPWRIGHT_SW_KILL: "0" })).toBe(false);
    expect(isServiceWorkerKilled({ SHIPWRIGHT_SW_KILL: "" })).toBe(false);
    expect(isServiceWorkerKilled({})).toBe(false);
  });

  // @covers FR-01.38
  it("the kill worker deletes only the worker's caches and unregisters itself", async () => {
    const listeners: Record<string, (e: { waitUntil: (p: Promise<unknown>) => void }) => void> = {};
    const deleted: string[] = [];
    let unregistered = false;
    let skipped = false;
    const scope = {
      addEventListener: (type: string, fn: (typeof listeners)[string]) => void (listeners[type] = fn),
      skipWaiting: () => void (skipped = true),
      registration: { unregister: async () => void (unregistered = true) },
    };
    const caches = {
      keys: async () => ["shipwright-precache-abc", "something-else"],
      delete: async (n: string) => void deleted.push(n),
    };
    vm.runInNewContext(KILL_WORKER_SOURCE, { self: scope, caches });
    expect(listeners.fetch).toBeUndefined();
    listeners.install!({ waitUntil: () => {} });
    expect(skipped).toBe(true);
    let work: Promise<unknown> = Promise.resolve();
    listeners.activate!({ waitUntil: (p) => void (work = p) });
    await work;
    expect(deleted).toEqual(["shipwright-precache-abc"]);
    expect(unregistered).toBe(true);
  });
});

describe("a build without a worker", () => {
  // @covers FR-01.38
  it("answers /sw.js with a 404, never the shell, so an installed worker is dropped by the browser", async () => {
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "static-nosw-"));
    try {
      fs.writeFileSync(path.join(bare, "index.html"), "<!doctype html><div id=root></div>");
      const delivery = createStaticDelivery(bare, () => false);
      const a = new Hono();
      a.use("/*", delivery.files);
      a.get("*", delivery.fallback);
      const res = await a.request("/sw.js");
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type") ?? "").not.toContain("text/html");
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }
  });
});
