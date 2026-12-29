/*
 * 131-shipwright-new-change.spec.ts — the create menu of a Shipwright 2.0
 * project (FR-01.01). Real browser and server.
 */
import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

test.describe("Create menu by Shipwright version", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-menu-");
    const res = await request.post("/api/projects", { data: { name: "Menu Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  // @covers FR-01.01
  test("offers New change in place of New iterate only for 2.0", async ({ page, request }) => {
    await page.goto(`/?view=board&projectId=${projectId}`);
    await page.getByTestId("create-menu-caret").click();
    await expect(page.getByTestId("create-menu-item-label-new-iterate")).toHaveText("New iterate");
    await expect(page.getByTestId("create-menu-item-new-task")).toBeVisible();
    await page.keyboard.press("Escape");

    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.reload();
    await expect(page.getByTestId("create-menu-primary")).toHaveText("New change");
    await page.getByTestId("create-menu-caret").click();
    await expect(page.getByTestId("create-menu-item-new-task")).toHaveCount(0);
    await expect(page.getByTestId("create-menu-item-new-pipeline")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("create-menu-item-label-new-iterate")).toHaveText("New change");
    await page.getByTestId("create-menu-item-new-pipeline").click({ force: true });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("plain-claude-button")).toBeVisible();
    await page.getByTestId("create-menu-item-new-iterate").click();
    await expect(page.getByRole("dialog")).toContainText("New Change");
    await expect(page.getByRole("dialog")).not.toContainText("New Iterate");
  });

  // @covers FR-01.01
  test("keeps New pipeline unselectable in the narrow All Projects menu", async ({ page, request }) => {
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto("/?view=board");
    await page.getByTestId("create-menu-cascade-trigger").click();
    await page.getByTestId(`create-menu-cascade-project-${projectId}`).click();
    const item = (id: string) => page.getByTestId(`create-menu-cascade-action-${projectId}-${id}`);
    await expect(item("new-iterate")).toContainText("New change");
    await expect(item("new-task")).toHaveCount(0);
    await expect(item("new-pipeline")).toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: "../.shipwright/runtime/narrow-menu.png" });
  });
});
