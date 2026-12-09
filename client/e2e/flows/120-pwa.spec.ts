/*
 * Spec 120 — installable app (FR-01.38, campaign mobile-app unit 11 "pwa").
 *
 * The service worker of the production build, on the isolated stack only (never a real origin):
 * it controls the page and the browser reports no installability errors; with the network off a
 * deep link opens the stored shell and says it is offline; nothing of /api is ever stored; a new
 * worker takes over, deletes the old cache and tells the open tab once; a tab that reaches for a
 * screen of an older build reloads itself once; the kill switch removes the worker and its caches;
 * the worker script and the manifest are never cached; the install entry on More and in Settings.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { watchForErrors } from "../helpers/page-errors";
import { measure } from "../helpers/touch-measure";
import { overflow } from "../helpers/settings-measure";
import { startSwProxy, type SwProxy } from "../helpers/sw-proxy";

test.use({ serviceWorkers: "allow" });
test.setTimeout(120_000); // the first visit installs every file of the build

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "120-pwa");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

/** Opens a page and waits until the worker has installed and controls it. */
async function controlled(page: Page, url = "/"): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("main-scroll-container")).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 60_000 });
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cacheKeys = (page: Page) => page.evaluate(() => caches.keys());
const cachedUrls = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const r of await (await caches.open(name)).keys()) out.push(new URL(r.url).pathname);
    }
    return out.sort();
  });

test.describe("worker on the desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("the worker controls the page and Chromium finds nothing that blocks installing", async ({ page }) => {
    const errors = watchForErrors(page);
    const missing: string[] = [];
    // an API answer is the app's own business (e.g. no assistants set up): only files of the app count here
    page.on("response", (r) => void (r.status() === 404 && !new URL(r.url()).pathname.startsWith("/api/") && missing.push(r.url())));
    await controlled(page);
    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
    expect(installabilityErrors).toEqual([]);
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw\.js$/);
    expect({ errors: errors.filter((e) => !/status of 404/.test(e)), missing }).toEqual({ errors: [], missing: [] });
  });

  test("the cache holds exactly the build's files, never an /api response", async ({ page }) => {
    await controlled(page);
    // visit screens that read the API, so a leak would have happened by now
    for (const url of ["/inbox", "/triage", "/projects", "/settings"]) {
      await page.goto(url);
      await expect(page.getByTestId("main-scroll-container")).toBeVisible();
      await page.waitForLoadState("networkidle").catch(() => {});
    }
    const keys = await cacheKeys(page);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^shipwright-precache-[0-9a-f]{16}$/);
    const urls = await cachedUrls(page);
    expect(urls.filter((u) => u.startsWith("/api"))).toEqual([]);
    expect(urls).toContain("/");
    expect(urls).toContain("/manifest.json");
    expect(urls.some((u) => /^\/assets\/SettingsPage-.*\.js$/.test(u))).toBe(true); // a lazy chunk
    expect(urls).not.toContain("/sw.js");
    expect(urls.some((u) => u.startsWith("/splash/"))).toBe(false);
    // the list in the script is the list in the cache
    const source = await (await page.request.get("/sw.js")).text();
    const listed = [...source.matchAll(/"url": "([^"]+)"/g)].map((m) => m[1]).sort();
    expect(urls).toEqual(listed);
  });

  test("the worker script and the manifest are always revalidated", async ({ request }) => {
    for (const [url, type] of [["/sw.js", /javascript/], ["/manifest.json", /json/]] as const) {
      const res = await request.get(url);
      expect(res.status()).toBe(200);
      expect(res.headers()["cache-control"]).toBe("no-cache");
      expect(res.headers()["content-type"]).toMatch(type);
    }
    const manifest = await (await request.get("/manifest.json")).json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });

  test("offline, a deep link opens the shell with an offline notice and none of the user's data", async ({ page, context }) => {
    await controlled(page, "/inbox");
    await controlled(page, "/");
    await expect(page.getByTestId("offline-banner")).toHaveCount(0);
    await context.setOffline(true);
    try {
      await page.goto("/inbox");
      await expect(page.getByTestId("offline-banner")).toContainText("You are offline.");
      await expect(page.getByTestId("main-scroll-container")).toBeVisible();
      const text = await page.locator("body").innerText();
      expect(text).not.toContain("120-pwa");
      // the Inbox says one calm thing: no loading, no invented count, no error card
      await expect(page.getByTestId("inbox-offline-note")).toBeVisible();
      await expect(page.getByText("Loading…")).toHaveCount(0);
      await expect(page.getByTestId("inbox-header-count")).toHaveCount(0);
      await expect(page.getByTestId("inbox-reminders-unavailable")).toHaveCount(0);
      // a screen that was never opened before works from the stored files, too
      await page.goto("/settings");
      await expect(page.getByTestId("settings-page")).toBeVisible();
      await expect(page.getByTestId("offline-banner")).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
    await page.reload();
    await expect(page.getByTestId("offline-banner")).toHaveCount(0);
  });

  test.describe("through a proxy that can serve another build", () => {
    let proxy: SwProxy;
    const base = process.env.BASE_URL!;
    test.beforeEach(async () => {
      proxy = await startSwProxy(base);
    });
    test.afterEach(async () => {
      await proxy.close();
    });

    const reg = (page: Page) => page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())!.update()));
    /** Serve the build's own worker as a "new build": another version, optionally without a precached file. */
    const newBuild = (version: string, without?: string) =>
      proxy.override("/sw.js", ({ body }) => {
        let text = body.toString("utf8").replace(/const VERSION = "[^"]+"/, `const VERSION = "${version}"`);
        if (without) {
          const entry = new RegExp(`\\{\\s*"url": "${escapeRe(without)}",\\s*"revalidate": false\\s*\\},?`);
          text = text.replace(entry, "");
        }
        return { body: text };
      });

    test("a new worker takes over, deletes the old cache and tells the open tab once", async ({ page }) => {
      await controlled(page, `${proxy.url}/`);
      const [first] = await cacheKeys(page);
      newBuild("e2e-next-1");
      await reg(page);
      await expect.poll(() => cacheKeys(page), { timeout: 60_000 }).toEqual(["shipwright-precache-e2e-next-1"]);
      expect(first).not.toBe("shipwright-precache-e2e-next-1");
      const notice = page.getByTestId("undo-toast").filter({ hasText: "A new version of the app is ready." });
      await expect(notice).toHaveCount(1);
      await expect(notice.getByRole("button", { name: "Reload" })).toBeVisible();
      // a second new version does not tell the same tab again
      newBuild("e2e-next-2");
      await reg(page);
      await expect.poll(() => cacheKeys(page), { timeout: 60_000 }).toEqual(["shipwright-precache-e2e-next-2"]);
      await notice.getByRole("button", { name: "Dismiss" }).click();
      await page.waitForTimeout(500);
      await expect(page.getByTestId("undo-toast")).toHaveCount(0);
      // the visit after that runs on the new worker without clearing anything by hand
      await page.reload();
      await expect(page.getByTestId("main-scroll-container")).toBeVisible();
      expect(await cacheKeys(page)).toEqual(["shipwright-precache-e2e-next-2"]);
    });

    test("a tab open across a new build that reaches for a screen of the old build reloads itself once", async ({ page }) => {
      await controlled(page, `${proxy.url}/`);
      const chunk = (await cachedUrls(page)).find((u) => /^\/assets\/SettingsPage-.*\.js$/.test(u))!;
      // the "new build": its worker no longer lists the old screen file, and the server no longer has it
      newBuild("e2e-newbuild", chunk);
      await reg(page);
      await expect.poll(() => cacheKeys(page), { timeout: 60_000 }).toEqual(["shipwright-precache-e2e-newbuild"]);
      expect(await cachedUrls(page)).not.toContain(chunk);
      let gone = true;
      proxy.hits.delete(chunk);
      proxy.override(chunk, ({ body }) => (gone ? { status: 404, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: '{"error":"Not found"}' } : { body }));
      // after the reload the new shell names a file that exists
      page.on("framenavigated", (f) => {
        if (f === page.mainFrame() && (proxy.hits.get(chunk) ?? 0) > 0) gone = false;
      });
      await page.getByTestId("sidebar-inline").getByRole("link", { name: "Settings" }).click();
      await expect(page.getByTestId("settings-page")).toBeVisible({ timeout: 30_000 });
      expect(proxy.hits.get(chunk)).toBeGreaterThanOrEqual(2);
      expect(await page.evaluate(() => sessionStorage.getItem("shipwright:chunk-reload-at"))).not.toBeNull();
    });

    test("a stale tab that has not yet got the new worker still reloads itself once when its screen file is gone", async ({ page }) => {
      await controlled(page, `${proxy.url}/`);
      const chunk = (await cachedUrls(page)).find((u) => /^\/assets\/SettingsPage-.*\.js$/.test(u))!;
      // no update check ran: the old worker still controls the tab and still holds the old file in its cache
      let gone = true;
      proxy.hits.delete(chunk);
      proxy.override(chunk, ({ body }) => (gone ? { status: 404, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: '{"error":"Not found"}' } : { body }));
      page.on("framenavigated", (f) => {
        if (f === page.mainFrame() && (proxy.hits.get(chunk) ?? 0) > 0) gone = false;
      });
      await page.getByTestId("sidebar-inline").getByRole("link", { name: "Settings" }).click();
      await expect(page.getByTestId("settings-page")).toBeVisible({ timeout: 30_000 });
      expect(proxy.hits.get(chunk)).toBeGreaterThanOrEqual(2);
      expect(await page.evaluate(() => sessionStorage.getItem("shipwright:chunk-reload-at"))).not.toBeNull();
    });

    test("the kill switch: the next visit removes the worker and its caches", async ({ page }) => {
      await controlled(page, `${proxy.url}/`);
      expect(await cacheKeys(page)).toHaveLength(1);
      // the kill switch's own script, read from the server source (a package of its own, so never imported)
      const server = fs.readFileSync(path.resolve(process.cwd(), "../server/src/core/sw-kill.ts"), "utf8");
      const found = /KILL_WORKER_SOURCE = `([\s\S]*?)`;/.exec(server);
      expect(found, "KILL_WORKER_SOURCE is in server/src/core/sw-kill.ts").not.toBeNull();
      const source = found![1]!.replace("${JSON.stringify(CACHE_PREFIX)}", '"shipwright-precache-"');
      expect(source).toContain("registration.unregister()");
      expect(source).toContain("caches.delete(name)");
      proxy.override("/sw.js", () => ({ headers: { "content-type": "text/javascript", "cache-control": "no-cache" }, body: source }));
      await reg(page);
      await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) === undefined), { timeout: 60_000 }).toBe(true);
      expect(await cacheKeys(page)).toEqual([]);
      // removing the worker is not "a new version is ready"
      await page.waitForTimeout(2500);
      await expect(page.getByTestId("undo-toast")).toHaveCount(0);
    });

    test("online, but the server answers 502: the stored shell opens and says the server cannot be reached", async ({ page }) => {
      await controlled(page, `${proxy.url}/`);
      proxy.override("/inbox", () => ({ status: 502, headers: { "content-type": "text/plain", "cache-control": "no-store" }, body: "bad gateway" }));
      await page.goto(`${proxy.url}/inbox`);
      const banner = page.getByTestId("offline-banner");
      await expect(banner).toContainText("The server cannot be reached.");
      expect(await page.evaluate(() => navigator.onLine)).toBe(true);
      await expect(page.getByTestId("inbox-offline-note")).toBeVisible();
      await expect(page.getByTestId("inbox-header-count")).toHaveCount(0);
      // the server is back: Reload returns to the normal page
      proxy.override("/inbox", undefined);
      await banner.getByRole("button", { name: "Reload" }).click();
      await expect(page.getByTestId("inbox-header-count")).toBeVisible();
      await expect(banner).toHaveCount(0);
    });
  });
});

test.describe("install entry", { tag: ["@FR-01.38"] }, () => {
  for (const [name, size] of [["phone", PHONE], ["tablet", TABLET]] as const) {
    test.describe(`iPhone/iPad ${name}`, () => {
      test.use({ hasTouch: true, isMobile: true, viewport: size, userAgent: IPHONE_UA, serviceWorkers: "block" });

      test("More lists Install as app, opens the Share steps in a sheet, and the sheet closes", async ({ page }) => {
        await page.goto("/more");
        await expect(page.getByTestId("more-page")).toBeVisible();
        const entry = page.getByRole("button", { name: "Install as app" });
        await expect(entry).toBeVisible();
        expect(await overflow(page)).toEqual([]);
        await entry.click();
        const sheet = page.getByTestId("install-sheet");
        await expect(sheet).toBeVisible();
        await expect(sheet.getByTestId("install-steps").getByRole("listitem")).toHaveCount(3);
        await expect(sheet).toContainText("Add to Home Screen");
        // a bottom sheet on the phone; the centred dialog every other form uses on a tablet, sized to its content
        const box = (await sheet.boundingBox())!;
        const done = (await sheet.getByRole("button", { name: "Got it" }).boundingBox())!;
        if (size === PHONE) {
          expect(box.width).toBeGreaterThan(size.width - 2);
          expect(done.width).toBeGreaterThan(size.width * 0.7);
        } else {
          expect(box.width).toBeLessThanOrEqual(561);
          expect(Math.abs(box.x + box.width / 2 - size.width / 2)).toBeLessThan(2);
          expect(box.height).toBeLessThan(size.height * 0.7);
          expect(done.width).toBeLessThan(220);
          expect(box.x + box.width - (done.x + done.width)).toBeLessThan(40);
        }
        expect(await measure(page, "smallText(12)")).toEqual([]);
        expect(await measure(page, "smallTargets(44)")).toEqual([]);
        await sheet.getByRole("button", { name: "Got it" }).click();
        await expect(sheet).toHaveCount(0);
      });

      test("Settings has the card with the steps", async ({ page }) => {
        await page.goto(size === PHONE ? "/settings/install-app" : "/settings");
        await expect(page.getByTestId("install-app-card")).toBeVisible();
        await expect(page.getByTestId("install-steps").getByRole("listitem")).toHaveCount(3);
        expect(await overflow(page)).toEqual([]);
        expect(await measure(page, "smallText(12)")).toEqual([]);
      });
    });
  }

  test.describe("browser with an install prompt, mouse", () => {
    test.use({ viewport: DESKTOP, serviceWorkers: "block" });

    test("the Settings card asks the browser and More has no entry before the prompt arrives", async ({ page }) => {
      await page.addInitScript(() => {
        (window as unknown as { __prompted: number }).__prompted = 0;
      });
      await page.goto("/settings");
      await expect(page.getByTestId("settings-page")).toBeVisible();
      await expect(page.getByTestId("install-app-card")).toHaveCount(0);
      await page.evaluate(() => {
        const e = new Event("beforeinstallprompt", { cancelable: true });
        Object.assign(e, {
          prompt: async () => void ((window as unknown as { __prompted: number }).__prompted += 1),
          userChoice: Promise.resolve({ outcome: "accepted" }),
        });
        window.dispatchEvent(e);
      });
      const button = page.getByTestId("install-app-button");
      await expect(button).toBeVisible();
      await button.click();
      expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
      await expect(page.getByTestId("install-app-card")).toHaveCount(0);
    });
  });
});
