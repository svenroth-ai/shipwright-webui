/*
 * FR-01.31 - a page of a FOREIGN origin cannot change state in the WebUI.
 * Real browser, real server, real shell (isolated stack). The foreign page is a page.route-fulfilled
 * `http://foreign.test/`, so the browser itself sets Origin and Sec-Fetch-Site on what it sends.
 */
import { cleanupProject, seedLocalStorage, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { API_BASE } from "../helpers/env";
import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

const FOREIGN = "http://foreign.test/";
let project: SeededProject;

const task = async (request: APIRequestContext, taskId: string) =>
  ((await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { liveSession?: boolean; boardColumn?: string } }).task;

/** Send a no-cors POST from the foreign page to the app and return the status the server answered (the browser shows the page an opaque response). */
async function foreignPost(page: Page, urlPath: string, init: { contentType?: string; body?: string } = {}): Promise<number> {
  const target = `${API_BASE}${urlPath}`;
  const answered = page.waitForResponse((r) => r.url() === target && r.request().method() === "POST", { timeout: 15_000 });
  await page.evaluate(
    async ({ url, contentType, body }) => {
      await fetch(url, { method: "POST", mode: "no-cors", ...(body !== undefined ? { body, headers: { "content-type": contentType ?? "text/plain" } } : {}) });
    },
    { url: target, contentType: init.contentType, body: init.body },
  );
  return (await answered).status();
}

// Chromium would otherwise stop a public-looking page from reaching a loopback server before the request leaves the browser
// (Private Network Access), and the server would never be asked. The switch makes the browser send what the user's browser sends today.
test.use({ launchOptions: { args: ["--disable-features=PrivateNetworkAccessSendPreflights,PrivateNetworkAccessForWorkers,LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"] } });

test.describe("a foreign web page cannot change state (FR-01.31)", () => {
  test.setTimeout(180_000);

  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "cross-site-write-refused" });
    await setActiveProject(page, project.projectId);
    await seedLocalStorage(page, { "shipwright:terminal-renderer": "dom" });
  });
  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  // @covers FR-01.31
  test("AC-1 + AC-2: a foreign page cannot end the session or move the card; the WebUI's own Stop still ends it", async ({ page, request, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "cross-site-write-"));
    const created = await request.post("/api/external/tasks", { data: { title: "cross-site write", cwd, actionId: "new-plain", projectId: project.projectId } });
    expect(created.ok()).toBeTruthy();
    const taskId = ((await created.json()) as { task: { taskId: string } }).task.taskId;
    try {
      expect((await request.post(`/api/external/tasks/${encodeURIComponent(taskId)}/launch`, { data: { actionId: "new-plain" } })).ok()).toBeTruthy();
      await page.goto(`/tasks/${taskId}`);
      await expect(page.getByTestId("embedded-terminal")).toHaveAttribute("data-ws-ready", "true", { timeout: 15_000 });
      await expect.poll(async () => (await task(request, taskId)).liveSession, { timeout: 15_000 }).toBe(true);
      const columnBefore = (await task(request, taskId)).boardColumn;
      expect(columnBefore).not.toBe("done");

      // A second page, on a foreign origin.
      const foreign = await context.newPage();
      await foreign.route(FOREIGN, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>foreign</title><p>foreign page</p>" }));
      await foreign.goto(FOREIGN);

      // The body-less close, and a text/plain POST carrying JSON to a JSON route (it would move the card to Done).
      expect(await foreignPost(foreign, `/api/terminal/${encodeURIComponent(taskId)}/close`)).toBe(403);
      expect(
        await foreignPost(foreign, `/api/external/tasks/${encodeURIComponent(taskId)}/column`, { contentType: "text/plain", body: JSON.stringify({ column: "done" }) }),
      ).toBe(403);

      // Nothing changed: the shell is alive and the card did not move.
      const after = await task(request, taskId);
      expect(after.liveSession).toBe(true);
      expect(after.boardColumn).toBe(columnBefore);
      await expect(page.getByTestId("embedded-terminal")).toHaveAttribute("data-ws-ready", "true");

      // AC-2: the WebUI's own page ends the session through its menu.
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByTestId("task-detail-menu-stop-terminal").click();
      await expect.poll(async () => (await task(request, taskId)).liveSession, { timeout: 20_000 }).toBe(false);
    } finally {
      await request.delete(`/api/external/tasks/${encodeURIComponent(taskId)}`).catch(() => undefined);
      await fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
