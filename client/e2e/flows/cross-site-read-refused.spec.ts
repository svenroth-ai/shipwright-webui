/*
 * FR-01.31 - a page of a FOREIGN origin cannot make the WebUI run a read handler (E-8).
 * Real browser, real server (isolated stack). The foreign page is a page.route-fulfilled `http://foreign.test/`, so the
 * browser itself sets Sec-Fetch-Site on what it sends.
 */
import { cleanupProject, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { API_BASE } from "../helpers/env";
import { test, expect, type Page } from "@playwright/test";

const FOREIGN = "http://foreign.test/";
let project: SeededProject;

// See cross-site-write-refused.spec.ts: without this switch Chromium stops the foreign page's loopback request itself.
test.use({ launchOptions: { args: ["--disable-features=PrivateNetworkAccessSendPreflights,PrivateNetworkAccessForWorkers,LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"] } });

/** A no-cors GET from `page`; returns the status the server answered (the page itself only sees an opaque response). */
async function noCorsGet(page: Page, urlPath: string): Promise<number> {
  const target = `${API_BASE}${urlPath}`;
  const answered = page.waitForResponse((r) => r.url() === target && r.request().method() === "GET", { timeout: 15_000 });
  await page.evaluate(async (url) => { await fetch(url, { mode: "no-cors" }).catch(() => undefined); }, target);
  return (await answered).status();
}

test.describe("a foreign web page cannot trigger an API read (FR-01.31)", () => {
  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "cross-site-read-refused" });
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  // @covers FR-01.31
  test("E-8: reads from a foreign page get 403; the WebUI's own page still loads its data", async ({ page, context }) => {
    const foreign = await context.newPage();
    await foreign.route(FOREIGN, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>foreign</title><p>foreign page</p>" }));
    await foreign.goto(FOREIGN);

    expect(await noCorsGet(foreign, "/api/readiness")).toBe(403);
    expect(await noCorsGet(foreign, "/api/external/pr-status?url=https%3A%2F%2Fgithub.com%2Fo%2Fr%2Fpull%2F1")).toBe(403);
    expect(await noCorsGet(foreign, "/api/external/inbox")).toBe(403);

    // The WebUI's own page: loads and reads through its own origin.
    await page.goto("/");
    const own = await page.evaluate(async () => (await fetch("/api/projects")).status);
    expect(own).toBe(200);
    const readiness = await page.evaluate(async () => (await fetch("/api/readiness")).status);
    expect(readiness).toBe(200);
  });
});
