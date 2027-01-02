/*
 * 133-sw-card-menu.spec.ts — the menu and the drag of a Shipwright 2.0 card
 * and the same menu on its row in the list views (FR-01.01). Real browser and server, a stub `sw.py` for the status; the two
 * write requests are answered in the browser, so nothing is stopped or resumed.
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

const NOT_MOVED = "Not moved. The column follows the status from Shipwright 2.0.";

test.describe("Card of a Shipwright 2.0 change: menu and drag", () => {
  let repo = "";
  let projectId = "";
  let writes: string[] = [];

  test.beforeEach(async ({ request, page }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-card-");
    await fs.writeFile(path.join(repo, "status.json"), JSON.stringify(STATUS));
    await fs.writeFile(path.join(repo, "sw.py"), 'print(open("status.json", encoding="utf-8").read())\n');
    const res = await request.post("/api/projects", { data: { name: "Card Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    writes = [];
    await page.route(/\/sw-changes\/[^/]+\/(stop|continue)$/, async (route) => {
      writes.push(route.request().url().split("/sw-changes/")[1]);
      await route.fulfill({ json: { message: "The stop takes effect after the current step." } });
    });
  });

  test.afterEach(async ({ request }) => {
    await request.put("/api/settings", { data: { taskView: "terminal" } });
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  const id = (name: string) => `sw:${projectId}:${name}`;

  async function open(page: Page, name: string) {
    await page.getByTestId(`task-card-menu-${id(name)}`).click();
  }
  const entry = (page: Page, kind: string, name: string) => page.getByTestId(`task-card-sw-${kind}-${id(name)}`);

  async function drag(page: Page, name: string, columnTestId: string) {
    const from = await page.getByTestId(`task-card-draggable-${id(name)}`).boundingBox();
    const to = await page.getByTestId(columnTestId).boundingBox();
    if (!from || !to) throw new Error("drag: missing bounding box");
    const x = from.x + from.width / 2;
    const y = from.y + from.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 14, y, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 120), { steps: 12 });
    await page.mouse.up();
  }

  async function board(page: Page) {
    await page.goto(`/?view=board&projectId=${projectId}`);
    await expect(page.getByTestId(`task-card-${id("working")}`)).toBeVisible({ timeout: 30_000 });
  }

  // @covers FR-01.01
  test("offers Open, Resume and Stop run by the change's state", async ({ page }) => {
    await board(page);
    await open(page, "working");
    await expect(entry(page, "open", "working")).toBeVisible();
    await expect(entry(page, "stop", "working")).toBeVisible();
    await expect(entry(page, "resume", "working")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await open(page, "shipped");
    await expect(page.getByRole("menuitem")).toHaveText(["Open"]);
    await page.keyboard.press("Escape");

    await open(page, "resting");
    await expect(page.getByRole("menuitem")).toHaveText(["Open", "Resume"]);
    await entry(page, "resume", "resting").click();
    await expect.poll(() => writes).toEqual(["resting/continue"]);

    await open(page, "resting");
    await entry(page, "open", "resting").click();
    await expect(page).toHaveURL(new RegExp(`/tasks/sw:${projectId}:resting$`));
  });

  // @covers FR-01.01
  for (const width of [1440, 390]) {
    test(`list view at ${width} px: a row has the card's menu`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?view=list&projectId=${projectId}`);
      await expect(page.getByTestId(`task-list-row-${id("working")}`)).toBeVisible({ timeout: 30_000 });
      // Phone: a sheet of buttons; wider: a menu of items.
      const entries = width < 768
        ? page.getByTestId("task-card-action-sheet").locator("button.sw-action")
        : page.getByRole("menuitem");
      for (const [name, texts] of [
        ["working", ["Open", "Stop run after this step"]],
        ["resting", ["Open", "Resume"]],
        ["shipped", ["Open"]],
      ] as const) {
        await open(page, name);
        await expect(entries).toHaveText([...texts]);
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
  test("terminal view: a drop stops a working change, anything else leaves the card", async ({ page, request }) => {
    await request.put("/api/settings", { data: { taskView: "terminal" } });
    await board(page);
    await drag(page, "working", "column-done");
    await expect(page.getByText(NOT_MOVED)).toBeVisible();
    await drag(page, "shipped", "column-in-progress");
    await drag(page, "resting", "column-draft");
    expect(writes).toEqual([]);
    await expect(page.getByTestId("column-done").getByTestId(`task-card-${id("shipped")}`)).toBeVisible();
    await expect(page.getByTestId("column-in-progress").getByTestId(`task-card-${id("resting")}`)).toBeVisible();

    await drag(page, "working", "column-draft");
    await expect.poll(() => writes).toEqual(["working/stop"]);
    await expect(page.getByTestId("column-in-progress").getByTestId(`task-card-${id("working")}`)).toBeVisible();
  });

  // @covers FR-01.01
  test("chat view: a drop never stops anything and the card stays", async ({ page, request }) => {
    await request.put("/api/settings", { data: { taskView: "chat" } });
    await board(page);
    for (const column of ["column-draft", "column-done"]) {
      await drag(page, "working", column);
      await expect(page.getByTestId("column-in-progress").getByTestId(`task-card-${id("working")}`)).toBeVisible();
    }
    await expect(page.getByText(NOT_MOVED).first()).toBeVisible();
    expect(writes).toEqual([]);
  });
});
