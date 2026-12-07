/*
 * Fast delivery on the isolated PRODUCTION stack (iterate-2026-12-07-frontend-
 * delivery-performance, FR-01.38): compressed + cached files (AC1-AC4), every
 * screen still opens from a lazy chunk (AC7), a placeholder instead of a blank
 * screen (AC8), and a tab from before an update recovers once (AC9).
 * The stack serves the real `vite build` output from client/dist, so files are
 * compared with the bytes on disk.
 */
import { test, expect, type APIResponse, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask } from "../helpers/fixtures";
import { flushPageEvents, watchForErrors } from "../helpers/page-errors";

// The spec's own location, not process.cwd(): client/e2e/flows -> client/dist. Read lazily (never at
// module load) so listing or collecting tests works without a build.
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist");
const SKIP_MESSAGE = "client/dist/index.html is missing: run `npm run build` in client/ first";

interface Dist {
  scriptUrl: string;
  styleUrl: string;
  onDisk: (url: string) => Buffer;
}
let cachedDist: Dist | null | undefined;
function dist(): Dist | null {
  if (cachedDist !== undefined) return cachedDist;
  const indexPath = path.join(DIST, "index.html");
  if (!fs.existsSync(indexPath)) return (cachedDist = null);
  const html = fs.readFileSync(indexPath, "utf8");
  cachedDist = {
    scriptUrl: /<script[^>]*src="([^"]+)"/.exec(html)![1]!,
    styleUrl: /<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/.exec(html)![1]!,
    onDisk: (url) => fs.readFileSync(path.join(DIST, url.replace(/^\//, ""))),
  };
  return cachedDist;
}

const varyTokens = (res: APIResponse) =>
  (res.headers()["vary"] ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);

test.describe("compressed, cached delivery (AC1-AC4)", () => {
  test.skip(() => !dist(), SKIP_MESSAGE);
  const encodings: Array<[string, string | undefined]> = [["br", "br"], ["gzip", "gzip"], ["identity", undefined]];

  for (const kind of ["scriptUrl", "styleUrl"] as const) {
    for (const [ae, expected] of encodings) {
      for (const origin of [undefined, "http://127.0.0.1:1"]) {
        test(`${kind === "scriptUrl" ? "entry script" : "stylesheet"} with Accept-Encoding ${ae}${origin ? " + Origin" : ""}`, { tag: ["@FR-01.38"] }, async ({ request }) => {
          const url = dist()![kind];
          const res = await request.get(url, {
            headers: { "Accept-Encoding": ae, ...(origin ? { Origin: origin } : {}) },
          });
          expect(res.status()).toBe(200);
          expect(res.headers()["content-encoding"]).toBe(expected);
          expect(varyTokens(res).filter((t) => t === "accept-encoding")).toHaveLength(1);
          expect(res.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
          expect((await res.body()).equals(dist()!.onDisk(url))).toBe(true);
        });
      }
    }
  }

  for (const url of ["/", "/index.html", "/triage", "/settings", "/tasks/abc"]) {
    for (const [ae, expected] of encodings) {
      test(`shell ${url} is no-cache with Accept-Encoding ${ae}`, { tag: ["@FR-01.38"] }, async ({ request }) => {
        const res = await request.get(url, { headers: { "Accept-Encoding": ae } });
        expect(res.status()).toBe(200);
        expect(res.headers()["cache-control"]).toBe("no-cache");
        expect(res.headers()["content-encoding"]).toBe(expected);
        expect((await res.body()).equals(dist()!.onDisk("/index.html"))).toBe(true);
      });
    }
  }

  test("images outside /assets are cached one day, other files outside /assets are no-cache, none immutable", { tag: ["@FR-01.38"] }, async ({ request }) => {
    for (const [url, expected] of [["/favicon-32.png", "public, max-age=86400"], ["/manifest.json", "no-cache"]] as const) {
      const res = await request.get(url);
      expect(res.status()).toBe(200);
      expect(res.headers()["cache-control"]).toBe(expected);
      expect(res.headers()["cache-control"] ?? "").not.toContain("immutable");
    }
  });

  test("a missing asset is a 404, not the shell", { tag: ["@FR-01.38"] }, async ({ request }) => {
    for (const url of ["/assets/does-not-exist.js", "/Assets/does-not-exist.js"]) {
      const res = await request.get(url, { headers: { "Accept-Encoding": "br" } });
      expect(res.status()).toBe(404);
      expect(res.headers()["cache-control"]).toBe("no-store");
      expect(await res.text()).not.toContain('id="root"');
    }
  });
});

test.describe("every screen opens from its own chunk (AC7, AC8, AC9)", () => {
  test.skip(() => !dist(), SKIP_MESSAGE);
  let project: Awaited<ReturnType<typeof seedProject>>;
  let task: Awaited<ReturnType<typeof seedTask>>;

  test.beforeAll(async ({ request }) => {
    project = await seedProject(request, { name: "Delivery perf project", adopted: true });
    task = await seedTask(request, { title: "Delivery perf task", projectId: project.projectId });
  });
  test.afterAll(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    await cleanupProject(request, project);
  });

  const screens = (): Array<[string, string, (p: Page) => ReturnType<Page["locator"]>]> => [
    ["/", "task board", (p) => p.getByTestId("task-board-page")],
    ["/projects", "Projects", (p) => p.getByRole("heading", { name: /^Projects/ })],
    ["/inbox", "Inbox", (p) => p.getByRole("heading", { name: /^Inbox/ })],
    ["/triage", "Triage", (p) => p.getByRole("heading", { name: /^Triage/ })],
    ["/org", "Org", (p) => p.getByRole("heading", { name: /^Org/ })],
    ["/settings", "Settings", (p) => p.getByRole("heading", { name: /^Settings/ })],
    ["/diagnostics", "Diagnostics", (p) => p.getByRole("heading", { name: /^Diagnostics/ })],
    [`/tasks/${"TASK"}`, "task detail", (p) => p.getByTestId("task-detail-page")],
    [`/projects/${"PROJECT"}/log`, "Ship's Log", (p) => p.getByTestId("ships-log-header")],
    ["/preview", "preview", (p) => p.getByTestId("preview-page-missing")],
  ];

  for (const [route, name, heading] of screens()) {
    test(`hard reload of ${route} shows ${name}`, { tag: ["@FR-01.38"] }, async ({ page }) => {
      const url = route.replace("TASK", task.taskId).replace("PROJECT", project.projectId);
      const errors = watchForErrors(page);
      page.on("response", (r) => {
        if (r.status() === 404) errors.push(`404: ${r.url()}`);
      });
      await page.goto(url);
      await expect(heading(page)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("route-error")).toHaveCount(0);
      await flushPageEvents(page);
      // /api/org/* answers 404 by design on a stack without Leadwright set up (presence probes), and
      // the browser logs those as a generic "Failed to load resource" console error. Any 404 OUTSIDE
      // /api (in particular any file under /assets) and every app script error still fails the test.
      expect(errors.filter((e) => e.startsWith("404:") && !new URL(e.slice(5).trim()).pathname.startsWith("/api/"))).toEqual([]);
      expect(errors.filter((e) => !e.startsWith("404:") && !/Failed to load resource.*404/.test(e) && !/WebSocket connection to .* failed/i.test(e))).toEqual([]);
    });
  }

  test("a hard reload shows the navigation and a still placeholder while the screen's code loads", { tag: ["@FR-01.38"] }, async ({ page }) => {
    await page.route("**/assets/SettingsPage-*.js", async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    });
    await page.goto("/settings", { waitUntil: "commit" });
    await expect(page.getByTestId("sidebar-inline")).toBeVisible();
    const fallback = page.getByTestId("route-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveCSS("animation-name", "none");
    await expect(fallback).toHaveCSS("overflow-y", "visible");
    await expect(page.getByRole("heading", { name: /^Settings/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^Settings/ })).toBeVisible({ timeout: 15_000 });
    await expect(fallback).toHaveCount(0);
  });

  test("on navigation between screens the previous screen stays until the new one is ready", { tag: ["@FR-01.38"] }, async ({ page }) => {
    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
    await page.route("**/assets/DiagnosticsPage-*.js", async (route) => {
      await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });
    await page.evaluate(() => {
      window.history.pushState({}, "", "/diagnostics");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForTimeout(800);
    await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
    await expect(page.getByTestId("route-fallback")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^Diagnostics/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /^Projects/ })).toHaveCount(0);
  });

  /** The count must not move any more: a short settle window after the polled value was reached. */
  async function settled(loads: { count: () => number }, expected: number): Promise<void> {
    await settleWindow();
    expect(loads.count()).toBe(expected);
  }
  const settleWindow = () => new Promise<void>((r) => setTimeout(r, 1500));

  function countMainFrameLoads(page: Page): { count: () => number } {
    let n = 0;
    // `load` fires once per document load; `framenavigated` also fires for same-document route changes.
    page.on("load", () => {
      n += 1;
    });
    return { count: () => n };
  }

  test("a screen file the server no longer has: the tab reloads once and shows the screen", { tag: ["@FR-01.38"] }, async ({ page }) => {
    let served404 = false;
    await page.route("**/assets/SettingsPage-*.js", async (route) => {
      if (!served404) {
        served404 = true;
        await route.fulfill({ status: 404, contentType: "text/plain", body: "gone" });
      } else {
        await route.continue();
      }
    });
    const loads = countMainFrameLoads(page);
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: /^Settings/ })).toBeVisible({ timeout: 15_000 });
    await expect.poll(loads.count).toBe(2); // the visit + exactly one self-reload
    await settled(loads, 2);
    await expect(page.getByTestId("route-error")).toHaveCount(0);
  });

  test("a second failure within 30 s shows the error screen with Reload and the navigation, never loops", { tag: ["@FR-01.38"] }, async ({ page }) => {
    await page.route("**/assets/SettingsPage-*.js", (route) =>
      route.fulfill({ status: 404, contentType: "text/plain", body: "gone" }),
    );
    const loads = countMainFrameLoads(page);
    await page.goto("/settings");
    await expect(page.getByTestId("route-error")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(page.getByTestId("sidebar-inline")).toBeVisible();
    await expect.poll(loads.count).toBe(2); // the visit + exactly one reload, then stop
    await settled(loads, 2);
    // another screen in the same tab inside the window: still no reload, and the failed file was really asked for
    const diagnosticsRequests: string[] = [];
    page.on("request", (r) => {
      if (/\/assets\/DiagnosticsPage-[^/]*\.js$/.test(r.url())) diagnosticsRequests.push(r.url());
    });
    await page.route("**/assets/DiagnosticsPage-*.js", (route) =>
      route.fulfill({ status: 404, contentType: "text/plain", body: "gone" }),
    );
    await page.evaluate(() => {
      window.history.pushState({}, "", "/diagnostics");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect.poll(() => diagnosticsRequests.length).toBeGreaterThanOrEqual(1);
    expect(new URL(page.url()).pathname).toBe("/diagnostics");
    await expect(page.getByTestId("route-error")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Diagnostics/ })).toHaveCount(0);
    await expect(page.getByTestId("sidebar-inline")).toBeVisible();
    await settled(loads, 2);
  });

  for (const [label, handle] of [
    ["the shell probe cannot connect", (route: import("@playwright/test").Route) => route.abort("connectionrefused")],
    ["the shell probe gets a 404", (route: import("@playwright/test").Route) =>
      route.fulfill({ status: 404, contentType: "application/json", body: '{"error":"Not found"}' })],
  ] as const) {
    test(`a missing screen file while ${label}: no reload, the error screen shows inside the live shell`, { tag: ["@FR-01.38"] }, async ({ page }) => {
      await page.route("**/assets/SettingsPage-*.js", (route) =>
        route.fulfill({ status: 404, contentType: "text/plain", body: "gone" }),
      );
      let probes = 0;
      await page.route(
        (u) => u.pathname === "/",
        (route) => {
          if (route.request().method() === "HEAD" || route.request().resourceType() === "fetch") {
            probes += 1;
            return handle(route);
          }
          return route.continue();
        },
      );
      const loads = countMainFrameLoads(page);
      await page.goto("/settings");
      await expect(page.getByTestId("route-error")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("sidebar-inline")).toBeVisible();
      await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
      expect(probes).toBeGreaterThanOrEqual(1);
      await expect.poll(loads.count).toBe(1);
      await settled(loads, 1);
      expect(await page.evaluate(() => sessionStorage.getItem("shipwright:chunk-reload-at"))).toBeNull();
    });
  }
});
