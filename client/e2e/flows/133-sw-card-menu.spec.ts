/*
 * 133-sw-card-menu.spec.ts — the menu and the board column of a Shipwright 2.0
 * card (FR-01.01). Real browser and server, a stub `sw.py` for the status; the
 * two write requests are answered in the browser, so nothing is stopped or resumed.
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

test.describe("Card of a Shipwright 2.0 change: menu and column", () => {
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
    await expect(page.getByRole("menuitem")).toHaveText(["Open", "Move to…"]);
    await page.keyboard.press("Escape");

    await open(page, "resting");
    await expect(page.getByRole("menuitem")).toHaveText(["Open", "Resume", "Move to…"]);
    await entry(page, "resume", "resting").click();
    await expect.poll(() => writes).toEqual(["resting/continue"]);

    await open(page, "resting");
    await entry(page, "open", "resting").click();
    await expect(page).toHaveURL(new RegExp(`/tasks/sw:${projectId}:resting$`));
  });

  const inColumn = (page: Page, column: string, name: string) =>
    page.getByTestId(column).getByTestId(`task-card-${id(name)}`);
  /** The drop's write, answered: only then is a reload a proof. */
  async function place(page: Page, name: string, column: string) {
    const saved = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/column"));
    await drag(page, name, column);
    expect((await saved).status()).toBe(200);
    await expect(inColumn(page, column, name)).toBeVisible();
  }

  // @covers FR-01.01
  for (const view of ["terminal", "chat"]) {
    test(`${view} view: a drop sets the column and nothing else, and the card stays after a reload`, async ({ page, request }) => {
      await request.put("/api/settings", { data: { taskView: view } });
      await board(page);
      const state = (name: string) => page.getByTestId(`task-card-${id(name)}`).getAttribute("data-task-state");
      const before = [await state("working"), await state("resting"), await state("shipped")];
      await expect(inColumn(page, "column-in-progress", "working")).toBeVisible();

      await place(page, "working", "column-draft");
      await place(page, "resting", "column-done");
      // Delivered before it was placed: taken out of Done it stays where put.
      await place(page, "shipped", "column-in-progress");

      await page.reload();
      await expect(inColumn(page, "column-draft", "working")).toBeVisible({ timeout: 30_000 });
      await expect(inColumn(page, "column-done", "resting")).toBeVisible();
      await expect(inColumn(page, "column-in-progress", "shipped")).toBeVisible();
      expect([await state("working"), await state("resting"), await state("shipped")]).toEqual(before);
      expect(writes).toEqual([]);

      // Kept on the server, not in the browser: a restarted server says the same.
      expect((await request.post("/__e2e/restart-server")).status()).toBe(204);
      await page.reload();
      await expect(inColumn(page, "column-draft", "working")).toBeVisible({ timeout: 30_000 });
      await expect(inColumn(page, "column-done", "resting")).toBeVisible();
    });
  }

  // @covers FR-01.01
  test("moves a card to Done when its change is delivered after it was placed", async ({ page }) => {
    test.setTimeout(150_000);
    await board(page);
    await place(page, "resting", "column-draft");
    const delivered = { delivery: { status: "delivered", date: "2026-12-21T10:00:00+01:00", revision: "fff1234def" } };
    await fs.writeFile(
      path.join(repo, "status.json"),
      JSON.stringify({ ...STATUS, changes: STATUS.changes.map((c) => (c.id === "resting" ? { ...c, ...delivered } : c)) }),
    );
    await expect(async () => {
      await page.reload();
      await expect(inColumn(page, "column-done", "resting")).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 90_000 });
  });

  // @covers FR-01.01
  test("phone: a card is moved by its menu, and stays there after a reload", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/?view=board&projectId=${projectId}`);
    const tab = (name: RegExp) => page.getByRole("radio", { name });
    await tab(/In progress/).click();
    await expect(page.getByTestId(`task-card-${id("working")}`)).toBeVisible({ timeout: 30_000 });
    await open(page, "working");
    await page.getByTestId(`task-card-movecol-trigger-${id("working")}`).click();
    const saved = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/column"));
    await page.getByTestId(`task-card-movecol-done-${id("working")}`).click();
    expect((await saved).status()).toBe(200);
    await page.reload();
    await tab(/Done/).click();
    await expect(page.getByTestId(`task-card-${id("working")}`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`task-card-${id("working")}`)).toHaveAttribute("data-task-state", "active");
    expect(writes).toEqual([]);
  });

  // @covers FR-01.01
  test("a 1.0 card is moved as before", async ({ page, request }) => {
    const other = await makeTaskCwd("iterate-e2e-one-card-");
    const made = await request.post("/api/projects", { data: { name: "One Repo", path: other, profile: "custom" } });
    const oneProject = ((await made.json()) as { data: { id: string } }).data.id;
    const task = await request.post("/api/external/tasks", { data: { title: "a 1.0 task", cwd: other, projectId: oneProject } });
    const { taskId } = ((await task.json()) as { task: { taskId: string } }).task;
    try {
      await page.goto(`/?view=board&projectId=${oneProject}`);
      const card = page.getByTestId("column-in-progress").getByTestId(`task-card-${taskId}`);
      await expect(page.getByTestId(`task-card-${taskId}`)).toBeVisible({ timeout: 30_000 });
      const saved = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/column"));
      const from = await page.getByTestId(`task-card-draggable-${taskId}`).boundingBox();
      const to = await page.getByTestId("column-in-progress").boundingBox();
      if (!from || !to) throw new Error("drag: missing bounding box");
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 14, from.y + from.height / 2, { steps: 5 });
      await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 12 });
      await page.mouse.up();
      expect((await saved).status()).toBe(200);
      await page.reload();
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId(`task-card-${taskId}`)).toHaveAttribute("data-task-state", "draft");
    } finally {
      await request.delete(`/api/external/tasks/${taskId}`);
      await request.delete(`/api/projects/${oneProject}`);
      await cleanupCwd(other);
    }
  });
});
