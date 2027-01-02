/*
 * 137-sw-list-menu.spec.ts — the row of a Shipwright 2.0 change in the list view
 * and the phone list has the menu of its board card (FR-01.01, FR-01.38). Real
 * browser and server, a stub `sw.py` for the status; the two write requests are
 * answered in the browser, so nothing is stopped or resumed. "Move to…" writes
 * the card's column on the real server.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const change = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  intent: `Intent of ${id}`,
  next_step: "implement",
  reason: "Commit the implementation",
  stop: null,
  open_decisions: [],
  delivery: { status: "not delivered", date: null, revision: null },
  unavailable: null,
  ...over,
});

const STATUS = {
  schema_version: 1,
  changes: [
    change("working", { run_active: true }),
    change("resting", { run_active: false }),
    change("shipped", {
      run_active: false,
      next_step: "Delivered",
      delivery: { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc1234def" },
    }),
  ],
  campaigns: [],
};

test.describe("List row of a Shipwright 2.0 change: the card's menu", () => {
  let repo = "";
  let projectId = "";
  let writes: string[] = [];

  test.beforeEach(async ({ request, page }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-list-");
    await fs.writeFile(path.join(repo, "status.json"), JSON.stringify(STATUS));
    await fs.writeFile(path.join(repo, "sw.py"), 'print(open("status.json", encoding="utf-8").read())\n');
    const res = await request.post("/api/projects", { data: { name: "List Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    writes = [];
    await page.route(/\/sw-changes\/[^/]+\/(stop|continue)$/, async (route) => {
      writes.push(route.request().url().split("/sw-changes/")[1]);
      await route.fulfill({ json: { message: "The stop takes effect after the current step." } });
    });
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  const id = (name: string) => `sw:${projectId}:${name}`;
  const open = (page: Page, name: string) => page.getByTestId(`task-card-menu-${id(name)}`).click();
  const entry = (page: Page, kind: string, name: string) => page.getByTestId(`task-card-sw-${kind}-${id(name)}`);
  const NAMES = ["working", "resting", "shipped"] as const;

  // @covers FR-01.38
  for (const width of [1440, 390]) {
    test(`at ${width} px a row offers what the board card offers`, async ({ page }) => {
      // The cards first, as the board draws them on a desk.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/?view=board&projectId=${projectId}`);
      await expect(page.getByTestId(`task-card-${id("working")}`)).toBeVisible({ timeout: 30_000 });
      const card: Record<string, string[]> = {};
      for (const name of NAMES) {
        await open(page, name);
        await expect(entry(page, "open", name)).toBeVisible();
        card[name] = (await page.getByRole("menuitem").allInnerTexts()).map((t) => t.trim());
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menuitem")).toHaveCount(0);
      }
      expect(card.working).toContain("Stop run after this step");
      expect(card.resting).toContain("Resume");

      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?view=list&projectId=${projectId}`);
      await expect(page.getByTestId(`task-list-row-${id("working")}`)).toBeVisible({ timeout: 30_000 });
      // Phone: a sheet of buttons; wider: a menu of items.
      const entries = width < 768
        ? page.getByTestId("task-card-action-sheet").locator("button.sw-action")
        : page.getByRole("menuitem");
      for (const name of NAMES) {
        await open(page, name);
        await expect(entries).toHaveText(card[name]);
        await page.keyboard.press("Escape");
        await expect(entries).toHaveCount(0);
      }
      await expect(page).toHaveURL(/view=list/);

      await open(page, "working");
      await entry(page, "stop", "working").click();
      await expect.poll(() => writes).toEqual(["working/stop"]);
      await open(page, "resting");
      await entry(page, "resume", "resting").click();
      await expect.poll(() => writes).toEqual(["working/stop", "resting/continue"]);
      await open(page, "resting");
      await entry(page, "open", "resting").click();
      await expect(page).toHaveURL(new RegExp(`/tasks/sw:${projectId}:resting$`));
    });
  }

  // @covers FR-01.01
  for (const width of [1440, 390]) {
    test(`at ${width} px "Move to…" on a row writes the column and starts or stops nothing`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?view=list&projectId=${projectId}`);
      const row = page.getByTestId(`task-list-row-${id("working")}`);
      await expect(row).toBeVisible({ timeout: 30_000 });
      const state = await row.getAttribute("data-task-state");
      const posted: string[] = [];
      page.on("request", (req) => {
        if (req.method() !== "GET") posted.push(new URL(req.url()).pathname);
      });

      await open(page, "working");
      await page.getByTestId(`task-card-movecol-trigger-${id("working")}`).click();
      const saved = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/column"));
      const done = page.getByTestId(`task-card-movecol-done-${id("working")}`);
      if (width >= 768) {
        // The submenu opens beside the menu: the pointer travels there, a jump would close it.
        await expect(done).toBeVisible();
        const to = (await done.boundingBox())!;
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
      }
      await done.click();
      expect((await saved).status()).toBe(200);

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/?view=board&projectId=${projectId}`);
      const card = page.getByTestId("column-done").getByTestId(`task-card-${id("working")}`);
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(card).toHaveAttribute("data-task-state", state!);
      expect(writes).toEqual([]);
      expect(posted.map((p) => decodeURIComponent(p))).toEqual([`/api/external/tasks/${id("working")}/column`]);
    });
  }
});
