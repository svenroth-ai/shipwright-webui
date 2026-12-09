/*
 * Spec 121 - installable app, updates and recovery (FR-01.38, campaign mobile-app unit 11 "pwa").
 *
 * The service worker of the production build on the isolated stack only, behind a proxy that can serve another build:
 * a new worker takes over, deletes the old cache and tells the open tab once; a tab that reaches for a screen of an
 * older build reloads itself once; the kill switch removes the worker and its caches; a 502 while online opens the
 * stored shell with the "cannot be reached" notice.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { cacheKeys, cachedUrls, controlled, escapeRe } from "../helpers/sw-page";
import { startSwProxy, type SwProxy } from "../helpers/sw-proxy";

test.use({ serviceWorkers: "allow" });
test.setTimeout(120_000); // the first visit installs every file of the build

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "121-pwa-updates");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

test.describe("worker updates and recovery", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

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
      const notice = page.getByTestId("undo-toast").filter({ hasText: "A new version is ready." });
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
      await expect(page.getByTestId("inbox-offline-card")).toBeVisible(); // the note sits in a card, readable on the photo
      await expect(page.getByTestId("inbox-offline-note")).toBeVisible();
      await expect(page.getByTestId("inbox-badge-problem")).toHaveCount(0); // no warning mark on the Inbox entry while away
      await expect(page.getByTestId("inbox-header-count")).toHaveCount(0);
      // the server is back: Reload returns to the normal page
      proxy.override("/inbox", undefined);
      await banner.getByRole("button", { name: "Reload" }).click();
      await expect(page.getByTestId("inbox-header-count")).toBeVisible();
      await expect(banner).toHaveCount(0);
    });
  });
});
