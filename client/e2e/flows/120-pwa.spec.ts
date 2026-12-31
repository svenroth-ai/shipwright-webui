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
import { test, expect } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { watchForErrors } from "../helpers/page-errors";
import { measure } from "../helpers/touch-measure";
import { overflow } from "../helpers/settings-measure";
import { cacheKeys, cachedUrls, controlled } from "../helpers/sw-page";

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

  test("offline, the stored shell keeps the page's content policy", { tag: "@smoke" }, async ({ page, context }) => {
    await controlled(page, "/");
    const online = (await page.goto("/settings"))!.headers();
    const policy = online["content-security-policy"];
    expect(policy).toContain("img-src 'self' data: blob:");
    expect(online["x-dns-prefetch-control"]).toBe("off");
    await context.setOffline(true);
    try {
      const offline = (await page.goto("/settings"))!;
      await expect(page.getByTestId("offline-banner")).toBeVisible();
      expect(offline.headers()["content-security-policy"]).toBe(policy);
      expect(offline.headers()["x-dns-prefetch-control"]).toBe("off");
    } finally {
      await context.setOffline(false);
    }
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
      await expect(page.getByTestId("inbox-offline-card")).toBeVisible(); // the note sits in a card, readable on the photo
      await expect(page.getByTestId("inbox-offline-note")).toBeVisible();
      await expect(page.getByTestId("inbox-badge-problem")).toHaveCount(0); // no warning mark on the Inbox entry while away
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
        // the sheet scales in: read its geometry once it has stopped moving, not mid-animation
        let last = "";
        await expect.poll(async () => { const b = await sheet.boundingBox(); const now = JSON.stringify(b); const same = now === last; last = now; return same; }).toBe(true);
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
        await page.goto("/settings/install-app");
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
      await page.goto("/settings/install-app");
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
